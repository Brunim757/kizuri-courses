// ============================================================
//  Publicação. Cada curso vira UM post no fórum da sua área:
//   - mensagem inicial: título, área, carga horária e resumo
//   - os PDFs da apostila logo abaixo, um a um
//
//  Regra dos PDFs: manda cada PDF INTEIRO. Só se algum passar do
//  limite do Discord (~10 MB) ele é dividido em partes, e essas
//  partes ganham "parte 1 / parte 2 / ..." na frente do nome.
//  Nada de PDF é guardado no host: baixa, envia e descarta.
// ============================================================
import { AttachmentBuilder, ChannelType } from 'discord.js';
import { PDFDocument } from 'pdf-lib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveForumIds, areaByKey, GUILD_ID } from '../config.js';
import { coursePdfs, listEnrolled } from '../sources/evg.js';
import { coursePdfs as gineadCoursePdfs, listCourses as listGineadCourses } from '../sources/ginead.js';
import { coursePdfs as ideaCoursePdfs, listCourses as listIdeaCourses, courseDetails as ideaCourseDetails } from '../sources/portalidea.js';
import { pending, get, all, byArea, markPublished, markTried, markSkipped, upsertCourses, pruneMissing } from '../db.js';
import { sleep } from '../util.js';
import { log, warn } from '../logger.js';

const MAX_FILE = 19 * 1024 * 1024;     // limite real por arquivo (testado: ~20 MB)
const MAX_FILES = 10;                  // anexos por mensagem
const MAX_MSG_BYTES = 45 * 1024 * 1024; // total por mensagem (testado: 45 MB passa)

function safeName(s = '', max = 80) {
  return String(s)
    .replace(/[^\p{L}\p{N} ._()-]+/gu, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, max) || 'apostila';
}

async function getForum(client, areaKey) {
  const id = resolveForumIds()[areaKey];
  if (!id) throw new Error(`sem fórum para a área ${areaKey}`);
  const forum = await client.channels.fetch(id).catch(() => null);
  if (!forum || forum.type !== ChannelType.GuildForum) throw new Error(`fórum inválido (${areaKey})`);
  return forum;
}

// ---------- PDF ----------

const execFileP = promisify(execFile);
let gsOk = null;

/** Ghostscript instalado? (opcional: só usado quando uma página sozinha é grande demais) */
async function hasGhostscript() {
  if (gsOk != null) return gsOk;
  try { await execFileP('gs', ['--version'], { timeout: 15000 }); gsOk = true; }
  catch { gsOk = false; }
  return gsOk;
}

/** Recompressão de emergência: reduz imagens sem mudar o conteúdo das páginas. */
async function compressPdf(buf) {
  if (!(await hasGhostscript())) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kizuri-pdf-'));
  const input = path.join(dir, 'in.pdf');
  const output = path.join(dir, 'out.pdf');
  try {
    fs.writeFileSync(input, buf);
    await execFileP('gs', [
      '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.5', '-dPDFSETTINGS=/ebook',
      '-dDetectDuplicateImages=true', '-dCompressFonts=true',
      '-dNOPAUSE', '-dBATCH', '-dQUIET', `-sOutputFile=${output}`, input,
    ], { timeout: 15 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 });
    const out = fs.readFileSync(output);
    if (!out.length || out.length >= buf.length) return null;
    log(`    PDF comprimido: ${(buf.length / 1048576).toFixed(1)} -> ${(out.length / 1048576).toFixed(1)} MB`);
    return out;
  } catch (e) {
    warn('compressão falhou:', e.message);
    return null;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* noop */ }
  }
}

async function buildPart(src, start, count) {
  const out = await PDFDocument.create();
  const pages = await out.copyPages(src, Array.from({ length: count }, (_, k) => start + k));
  for (const p of pages) out.addPage(p);
  return Buffer.from(await out.save());
}

/** Divide um PDF que não cabe em partes menores que o limite. */
async function splitPdf(buf, budget = MAX_FILE) {
  // capNumbers: alguns PDFs trazem números absurdos (ex.: 3.4e38) que
  // confundem leitores; limitar ao máximo seguro evita o aviso e o risco.
  const src = await PDFDocument.load(buf, { ignoreEncryption: true, updateMetadata: false, capNumbers: true });
  const n = src.getPageCount();
  if (n <= 1) return [buf];
  const perPage = buf.length / n;
  const count0 = Math.max(1, Math.floor((budget * 0.85) / perPage));
  const parts = [];
  let start = 0;
  while (start < n) {
    let cnt = Math.min(count0, n - start);
    let bytes = await buildPart(src, start, cnt);
    while (bytes.length > budget) {
      if (cnt === 1) {
        // Uma página sozinha já passa do limite: não dá para dividir mais.
        const err = new Error(`página única de ${(bytes.length / 1048576).toFixed(1)} MB (limite ${(budget / 1048576).toFixed(0)} MB)`);
        err.code = 'PDF_PAGE_TOO_BIG';
        throw err;
      }
      cnt = Math.max(1, Math.floor(cnt / 2));
      bytes = await buildPart(src, start, cnt);
    }
    parts.push(bytes);
    start += cnt;
  }
  return parts;
}

// ---------- envio (agrupa anexos sem estourar o Discord) ----------

class Sender {
  constructor(thread) {
    this.thread = thread; this.files = []; this.bytes = 0;
    this.sent = 0; this.failed = [];
  }
  async add(buffer, name) {
    if (this.files.length && (this.files.length >= MAX_FILES || this.bytes + buffer.length > MAX_MSG_BYTES)) await this.flush();
    this.files.push(new AttachmentBuilder(buffer, { name }));
    this.bytes += buffer.length;
    if (this.files.length >= MAX_FILES) await this.flush();
  }
  async flush() {
    if (!this.files.length) return;
    const batch = this.files; this.files = []; this.bytes = 0;

    if (await this.send(batch)) { this.sent += batch.length; await sleep(900); return; }

    warn(`envio em lote falhou (${batch.length} arquivo(s), ${(batch.reduce((s, f) => s + f.attachment.length, 0) / 1048576).toFixed(1)} MB), tentando um a um`);
    for (const f of batch) {
      if (await this.send([f])) { this.sent++; await sleep(600); }
      else this.failed.push(f.name);
    }
    await sleep(900);
  }
  /** Tenta enviar; repete só quando vale a pena (rede, 429, 5xx). */
  async send(files) {
    for (let i = 0; i < 4; i++) {
      try {
        await this.thread.send({ files });
        return true;
      } catch (e) {
        const status = e.status || e.httpStatus || 0;
        const retriable = !status || status === 429 || status >= 500;
        if (!retriable) { warn('envio recusado:', status, e.message); return false; }
        await sleep(2000 * (i + 1));
      }
    }
    return false;
  }
}

// ---------- limite de tópicos ativos ----------
//
// O Discord deixa no máximo 1000 tópicos ativos por servidor. Com um
// catálogo grande isso estoura. Quando estamos perto do teto, os posts
// mais antigos são arquivados (continuam acessíveis pelo /curso e pelo
// "mostrar arquivados" do fórum) para abrir espaço.
const ACTIVE_LIMIT = 950;

async function ensureThreadRoom(client, target = 850) {
  try {
    const guild = client.guilds.cache.get(GUILD_ID) || await client.guilds.fetch(GUILD_ID);
    const active = await guild.channels.fetchActiveThreads();
    const threads = [...active.threads.values()];
    if (threads.length < ACTIVE_LIMIT) return;
    threads.sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0));
    const cut = Math.max(1, threads.length - target);
    let n = 0;
    for (const t of threads.slice(0, cut)) {
      if (await t.setArchived(true, 'Liberar espaço (limite de tópicos ativos)').then(() => true).catch(() => false)) n++;
    }
    if (n) log(`  catálogo: ${n} tópico(s) antigo(s) arquivado(s) para abrir espaço`);
  } catch (e) {
    warn('não consegui liberar tópicos:', e.message);
  }
}

// ---------- post ----------

function postContent(course) {
  const area = areaByKey(course.area);
  const cert = course.source === 'ginead' ? 'Certificado opcional'
    : course.source === 'portalidea' ? 'Certificado pago (opcional)'
    : 'Certificado';
  const head = `# ${course.title}\n> ${course.provider}${course.duration ? ` · ${course.duration}` : ''} · ${cert} · ${area.label}`;
  const desc = (course.description || '').trim();
  const foot = '📄 A apostila está nos anexos abaixo.';
  return [head, '', desc.slice(0, 1200), '', foot].join('\n').slice(0, 2000);
}

export async function publishCourse(client, course) {
  // Baixa os PDFs ANTES de criar o post: se a fonte falhar, não fica post vazio.
  let pdfs;
  if (course.source === 'ginead') {
    const r = await gineadCoursePdfs(course);
    pdfs = r.pdfs;
    // guarda duração/descrição da página pública para o post e para a busca
    if (r.duration || r.description) {
      course.duration = course.duration || r.duration;
      course.description = course.description || r.description;
      upsertCourses([{ id: course.id, duration: course.duration, description: course.description }]);
    }
  } else if (course.source === 'portalidea') {
    // PDF oficial quando existe; senão a fonte monta a partir do HTML.
    const [r, extra] = await Promise.all([ideaCoursePdfs(course), ideaCourseDetails(course).catch(() => null)]);
    pdfs = r.pdfs;
    if (extra) { r.duration = r.duration || extra.duration; r.description = r.description || extra.description; }
    if (r.duration || r.description) {
      course.duration = course.duration || r.duration;
      course.description = course.description || r.description;
      upsertCourses([{ id: course.id, duration: course.duration, description: course.description }]);
    }
  } else {
    ({ pdfs } = await coursePdfs(course.oferta));
  }
  if (!pdfs.length) return null; // curso sem PDF não vira post

  // Prepara TODOS os anexos antes de criar o post (se algum falhar, nem posta).
  const files = [];
  for (const pdf of pdfs) {
    const base = safeName(pdf.name || course.title);
    let buf = pdf.buffer;

    if (buf.length <= MAX_FILE) {
      files.push({ buffer: buf, name: `${base}.pdf` });
    } else {
      let parts = null;
      try {
        parts = await splitPdf(buf);
      } catch (e) {
        if (e.code !== 'PDF_PAGE_TOO_BIG') throw e;
        // Uma página sozinha passa do limite: tenta comprimir o PDF antes de desistir.
        const small = await compressPdf(buf);
        if (!small) throw e;
        buf = small;
        if (buf.length <= MAX_FILE) files.push({ buffer: buf, name: `${base}.pdf` });
        else parts = await splitPdf(buf);
      }
      if (parts) {
        parts.forEach((part, i) => {
          // só os PDFs divididos ganham "parte N" na frente
          const nm = parts.length > 1 ? `parte ${i + 1} - ${base}.pdf` : `${base}.pdf`;
          files.push({ buffer: part, name: nm });
        });
      }
    }
    pdf.buffer = null; // libera o original
  }

  const forum = await getForum(client, course.area);
  const name = course.title.replace(/[\n\r]/g, ' ').slice(0, 100) || 'Curso';

  let thread = null;
  for (let attempt = 0; attempt < 3 && !thread; attempt++) {
    try {
      thread = await forum.threads.create({ name, message: { content: postContent(course) } });
    } catch (e) {
      const msg = String(e.message || '');
      if (attempt < 2 && /thread|limit|máximo|maximum|archive/i.test(msg)) {
        warn('  criação do post falhou (limite de tópicos?), liberando espaço…');
        await ensureThreadRoom(client, 800);
        await sleep(5000);
        continue;
      }
      throw e;
    }
  }
  if (!thread) throw new Error('não consegui criar o post (limite de tópicos ativos)');

  const sender = new Sender(thread);
  try {
    for (const f of files) await sender.add(f.buffer, f.name);
    await sender.flush();
    if (sender.sent !== files.length) {
      const fail = sender.failed.length ? ` | falhou: ${sender.failed.slice(0, 3).join(', ')}` : '';
      throw new Error(`enviou ${sender.sent}/${files.length} anexos${fail}`);
    }
  } catch (e) {
    await thread.delete().catch(() => {});
    throw e;
  }

  markPublished(course.id, { forum: forum.id, thread: thread.id, pages: sender.sent });
  return thread;
}

// ---------- catálogo + fila ----------

export async function refreshCatalog() {
  // O Portal IDEA bloqueia IPs de datacenter sem aviso. No CI o catálogo
  // dele vem do data/catalog.json já commitado (PORTALIDEA_REFRESH=0);
  // a atualização é feita de uma máquina residencial.
  const refreshIdea = process.env.PORTALIDEA_REFRESH !== '0';
  const [evg, ginead, idea] = await Promise.all([
    listEnrolled().catch((e) => { warn('catálogo EVG:', e.message); return []; }),
    listGineadCourses().catch((e) => { warn('catálogo GINEAD:', e.message); return []; }),
    refreshIdea
      ? listIdeaCourses().catch((e) => { warn('catálogo Portal IDEA:', e.message); return []; })
      : Promise.resolve([]),
  ]);
  const added = upsertCourses([...evg, ...ginead, ...idea]);
  // Só remove o que sumiu quando a fonte respondeu de verdade.
  const prunedEvg = evg.length ? pruneMissing(evg.map((c) => c.id), 'evg') : 0;
  const prunedGinead = ginead.length ? pruneMissing(ginead.map((c) => c.id), 'ginead') : 0;
  const prunedIdea = idea.length ? pruneMissing(idea.map((c) => c.id), 'portalidea') : 0;
  const pruned = prunedEvg + prunedGinead + prunedIdea;
  log(`catálogo: ${evg.length} EVG + ${ginead.length} GINEAD + ${idea.length} Portal IDEA (${added} novos${pruned ? `, ${pruned} removidos` : ''})`);
  return { total: evg.length + ginead.length + idea.length, evg: evg.length, ginead: ginead.length, idea: idea.length, added, pruned };
}

let running = false;

/** Reconhece posts que já existem no Discord (rodada interrompida, catalog antigo). */
export async function syncPublishedFromDiscord(client) {
  const ids = resolveForumIds();
  let found = 0;
  for (const [area, forumId] of Object.entries(ids)) {
    const forum = await client.channels.fetch(forumId).catch(() => null);
    if (!forum) continue;
    const names = new Map();
    const active = await forum.threads.fetchActive().catch(() => null);
    for (const t of active?.threads?.values() || []) names.set(t.name, t);
    const archived = await forum.threads.fetchArchived({ limit: 100 }).catch(() => null);
    for (const t of archived?.threads?.values() || []) if (!names.has(t.name)) names.set(t.name, t);

    for (const c of byArea(area)) {
      if (c.thread) continue;
      const key = c.title.replace(/[\n\r]/g, ' ').slice(0, 100) || 'Curso';
      const t = names.get(key);
      if (!t) continue;
      // Confere a fonte no post: EVG, GINEAD e Portal IDEA podem ter curso com o mesmo título.
      const msg = await t.fetchStarterMessage().catch(() => null);
      const content = msg?.content || '';
      const src = c.source || 'evg';
      const marker = src === 'ginead' ? 'GINEAD' : src === 'portalidea' ? 'Portal IDEA' : 'Escola Virtual de Governo';
      if (!content.includes(marker)) continue;
      markPublished(c.id, { forum: forumId, thread: t.id, pages: c.pages || 0 });
      found++;
    }
  }
  if (found) log(`catálogo: ${found} post(s) que já existiam foram reconhecidos`);
  return found;
}

/** Publica os cursos que ainda não têm post. Retomável. */
export async function publishPending(client, { limit = Infinity, watch = false, deadline = Infinity, match = '', source = '' } = {}) {
  if (running) return { published: 0, remaining: pending().length, busy: true };
  running = true;
  const needle = String(match || '').toLowerCase();
  await ensureThreadRoom(client);
  try {
    let done = 0;
    for (;;) {
      const list = pending()
        .filter((c) => (c.tries || 0) < 8)
        .filter((c) => !source || (c.source || 'evg') === source)
        .filter((c) => !needle || (c.title || '').toLowerCase().includes(needle));
      if (!list.length) break;
      let ok = 0;
      for (const c of list) {
        if (done >= limit) return { published: done, remaining: pending().length, limited: true };
        if (Date.now() >= deadline) return { published: done, remaining: pending().length, timeUp: true };
        const full = get(c.id) || c;
        try {
          const t = await publishCourse(client, full);
          if (t) {
            done++;
            log(`  ✔ publicado: ${full.title.slice(0, 60)}`);
          } else {
            markSkipped(c.id, 'sem PDF');
            log(`  – sem PDF, pulado: ${full.title.slice(0, 55)}`);
          }
          ok++;
        } catch (e) {
          if (e.code === 'PDF_PAGE_TOO_BIG') {
            markSkipped(c.id, e.message);
            warn('  – pulado:', full.title.slice(0, 55), '|', e.message);
            ok++;
          } else {
            markTried(c.id, { error: e.message });
            warn('publicar falhou:', full.title.slice(0, 40), e.message);
          }
        }
        await sleep(1500);
        // A cada 25 posts, confere o teto de tópicos ativos do servidor.
        if (done && done % 25 === 0) await ensureThreadRoom(client);
      }
      if (!ok) break;          // nada avançou — evita loop infinito
      if (!watch) break;
      if (done >= limit) break;
    }
    return { published: done, remaining: pending().length };
  } finally {
    running = false;
  }
}
