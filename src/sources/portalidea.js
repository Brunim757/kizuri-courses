// ============================================================
//  Fonte: Portal IDEA — portalidea.com.br
//
//  Catálogo grande (~2.900 cursos livres gratuitos). O material
//  é público, sem login. Dois formatos de apostila:
//
//   1. PDF oficial em /apostila-arquivo/<titulo>-apostilaNN.pdf
//      (a maioria). É o material de verdade, com imagens — vale
//      mais que qualquer coisa montada aqui.
//   2. Alguns cursos só têm o texto em HTML (páginas
//      apostila__page). Nesses, o PDF é montado a partir do
//      texto oficial, para o curso não ficar sem apostila.
//
//  O catálogo sai do sitemap-apostilas.xml (uma lista só, cobre
//  tudo). Título/área/descrição vêm da página do curso (JSON-LD).
//  A área é a categoria do site traduzida para as áreas do server.
// ============================================================
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { cleanText, decodeEntities, slugify } from '../util.js';
import { log, warn } from '../logger.js';

const BASE = 'https://portalidea.com.br';
// O site responde 403 para User-Agent de bot (mesmo de IP residencial).
// Com UA de navegador a resposta é 200 — inclusive nos runners do CI.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const HEADERS = {
  'User-Agent': UA,
  'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
  Referer: `${BASE}/`,
};
const PROVIDER = 'Portal IDEA';
const CONCURRENCY = 8;
// No CI as páginas do site são bloqueadas; lá só os PDFs estáticos valem.
const HTML_FALLBACK = process.env.PORTALIDEA_HTML_FALLBACK !== '0';
const MAX_PDF_MB = 120;
const RETRIABLE = new Set([403, 408, 425, 429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- limite de requisições ----
//
// O site libera ~500 requisições por minuto por IP; acima disso responde
// 403 para tudo (e volta ao normal em ~30s). Aqui as requisições passam
// por um portão: no máximo 6 por segundo (360/min) e, se um 403 aparecer
// mesmo assim, todas as tarefas esperam antes de continuar.
const RATE_PER_SEC = 6;
const BLOCK_MS = 45000;
let nextSlot = 0;
let blockedUntil = 0;

async function gate() {
  for (;;) {
    const now = Date.now();
    if (now < blockedUntil) { await sleep(Math.min(2000, blockedUntil - now)); continue; }
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + Math.ceil(1000 / RATE_PER_SEC);
    if (slot > now) await sleep(slot - now);
    return;
  }
}

function blockFor(ms) {
  const until = Date.now() + ms;
  if (until > blockedUntil) blockedUntil = until;
}

// Categorias do site (57 bases) -> áreas do servidor (26).
const CATEGORY_AREA = {
  'administracao': 'administracao',
  'agricultura': 'sustentabilidade',
  'animais': 'profissoes',
  'artes': 'design',
  'assistencia-social': 'saude',
  'atualizacao-profissional': 'profissoes',
  'biologia': 'saude',
  'ciencia': 'educacao',
  'ciencias-da-natureza': 'educacao',
  'ciencias-humanas': 'educacao',
  'comunicacao-social': 'comunicacao',
  'construcao-civil': 'construcao',
  'contabilidade': 'financas',
  'culinaria': 'gastronomia',
  'direito': 'direito',
  'educacao': 'educacao',
  'educacao-fisica': 'saude',
  'enfermagem': 'saude',
  'esporte': 'saude',
  'estetica-e-beleza': 'profissoes',
  'farmacia': 'saude',
  'financas': 'financas',
  'fisica-quantica': 'educacao',
  'fisioterapia': 'saude',
  'gestao': 'gestao',
  'hidraulica': 'construcao',
  'idiomas': 'idiomas',
  'industria-e-tecnologia': 'eletrica',
  'informatica': 'informatica',
  'iniciacao-profissional': 'profissoes',
  'recursos-humanos': 'administracao',
  'conhecimentos-gerais': 'educacao',
  'fonoaudiologia': 'saude',
  'jornalismo': 'comunicacao',
  'logistica': 'compras',
  'marketing': 'comunicacao',
  'mecanica': 'eletrica',
  'meio-ambiente': 'sustentabilidade',
  'musica': 'design',
  'nutricao': 'saude',
  'odontologia': 'saude',
  'outras-areas': 'profissoes',
  'pedagogia': 'educacao',
  'politica': 'gestao',
  'psicanalise': 'saude',
  'psicologia': 'saude',
  'quimica': 'educacao',
  'redes-sociais-games-e-gamificacao-na-educacao': 'educacao',
  'religiao': 'educacao',
  'saneamento': 'sustentabilidade',
  'saude': 'saude',
  'seguranca': 'seguranca',
  'seguranca-do-trabalho': 'seguranca-trabalho',
  'sociologia': 'educacao',
  'tecnologia': 'informatica',
  'telemarketing': 'comunicacao',
  'terapias-integrativas': 'saude',
  'transporte': 'sustentabilidade',
  'turismo': 'turismo',
  'veterinaria': 'saude',
};

const areaForCategory = (nameOrSlug = '') => {
  // aceita tanto "categoria-saude-2" (slug) quanto "Assistência Social" (nome)
  const base = slugify(String(nameOrSlug).replace(/^categoria-/, '').replace(/-\d+$/, ''));
  return CATEGORY_AREA[base] || 'profissoes';
};

/** Nome oficial do PDF: sem acento (o caractere some, não é trocado), minúsculo, hífen. */
function normTitle(title = '') {
  return String(title)
    .replace(/[^\x20-\x7E]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleFromSlug(slug = '') {
  return String(slug).split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
}

/** Roda `worker` sobre `items` com no máximo `size` em paralelo. */
async function pool(items, size, worker) {
  const list = [...items];
  let i = 0;
  const runners = Array.from({ length: Math.min(size, list.length) }, async () => {
    while (i < list.length) {
      const idx = i++;
      await worker(list[idx]);
    }
  });
  await Promise.all(runners);
}

async function fetchText(url, tries = 5) {
  const res = await fetchRetry(url, 'text/html,application/xml', tries);
  return res.text();
}

/** GET com portão de taxa e pausa global em 403/429/5xx. */
async function fetchRetry(url, accept = 'text/html', tries = 6, extra = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      await gate();
      const res = await fetch(url, { headers: { ...HEADERS, ...extra, Accept: accept } });
      if (res.ok) return res;
      last = Object.assign(new Error(`http ${res.status}`), { status: res.status });
      if (!RETRIABLE.has(res.status)) throw last;
      if (res.status === 403 || res.status === 429) {
        // Cota estourada: para todo mundo por um tempo em vez de insistir.
        blockFor(BLOCK_MS);
        warn(`portalidea: limite de requisições (${res.status}), pausando ${BLOCK_MS / 1000}s`);
      }
    } catch (e) {
      if (e.status && !RETRIABLE.has(e.status)) throw e;
      last = e;
    }
    await sleep(400 * 2 ** i + Math.random() * 400);
  }
  throw last;
}

/** Baixa o PDF real, se existir. Devolve null quando não há (404/410/HTML). */
async function fetchRealPdf(url) {
  let res;
  try {
    res = await fetchRetry(url, 'application/pdf', 4);
  } catch (e) {
    if (e.status === 404 || e.status === 410) return null;
    throw e;
  }
  const type = res.headers.get('content-type') || '';
  const buf = Buffer.from(await res.arrayBuffer());
  if (!type.includes('pdf') && buf.subarray(0, 5).toString('latin1') !== '%PDF-') return null;
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return null;
  if (buf.length > MAX_PDF_MB * 1024 * 1024) { warn(`portalidea pdf grande demais (${(buf.length / 1048576).toFixed(1)} MB), pulando`); return null; }
  return buf;
}

// ============================================================
//  Catálogo
// ============================================================

/** mapa slug -> { seqs:Set, urls:Map<seq,url> } a partir do sitemap. */
export async function loadSitemap() {
  const xml = await fetchText(`${BASE}/sitemap-apostilas.xml`);
  const map = new Map();
  for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    const u = m[1];
    const mm = u.match(/\/apostila\/(\d+)\/(\d+)\/(.+)$/);
    if (!mm) continue;
    const slug = mm[3].split('/').pop();
    const seq = Number(mm[2]);
    if (!slug || !Number.isFinite(seq) || seq < 1) continue;
    const e = map.get(slug) || { seqs: new Set(), urls: new Map() };
    e.seqs.add(seq);
    if (!e.urls.has(seq)) e.urls.set(seq, u);
    map.set(slug, e);
  }
  return map;
}

/** Título, descrição, área e carga horária a partir da página do curso. */
export async function fetchCourseMeta(slug) {
  const html = await fetchText(`${BASE}/curso-gratuito-${slug}`);
  let items = [];
  const raw = (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
  if (raw) {
    try { const j = JSON.parse(raw); items = Array.isArray(j) ? j : [j]; } catch { /* ignora */ }
  }
  const course = items.find((x) => x && x['@type'] === 'Course') || {};
  const crumb = items.find((x) => x && x['@type'] === 'BreadcrumbList');
  const catUrl = (crumb?.itemListElement || [])
    .map((x) => x?.item || '')
    .find((u) => /\/categoria-/.test(u)) || '';
  const horas = html.match(/(\d+)\s*Horas?\s*a\s*(\d+)\s*Horas?/i);
  return {
    title: String(course.name || '').trim() || titleFromSlug(slug),
    description: String(course.description || '').trim(),
    area: areaForCategory(catUrl.split('/').pop()),
    duration: horas ? `${horas[1]}h a ${horas[2]}h` : '',
  };
}

/**
 * Catálogo pela busca paginada do site (`/listacursos-a-N`).
 *
 * A busca traz 20 cursos por página com título, carga horária e
 * categoria — e o termo "a" alcança o catálogo inteiro (~146 páginas).
 * É muito mais barato que abrir as ~2.900 páginas de curso (o site
 * corta em ~500 requisições por minuto).
 */
export async function loadListing() {
  const first = await fetchText(`${BASE}/listacursos-a-1`);
  const last = Math.max(
    ...[...first.matchAll(/listacursos-a-(\d+)/g)].map((m) => Number(m[1])),
    1,
  );

  const pages = [{ n: 1, html: first }];
  const rest = Array.from({ length: last - 1 }, (_, i) => i + 2);
  let fails = 0;
  await pool(rest, CONCURRENCY, async (n) => {
    if (fails > 10) return;                      // IP bloqueado: desiste já
    try {
      pages.push({ n, html: await fetchText(`${BASE}/listacursos-a-${n}`) });
    } catch (e) {
      if (++fails > 10) throw new Error(`listagem bloqueada (${e.message})`);
      warn(`portalidea listagem página ${n}:`, e.message);
    }
  });

  const courses = new Map();
  for (const { html } of pages) {
    for (const m of html.matchAll(/<a[^>]+class="cardCurso[^"]*"[^>]*href="([^"]+)"([\s\S]*?)<\/a>/g)) {
      const slug = (m[1].match(/curso-gratuito-([a-z0-9-]+)/) || [])[1];
      if (!slug) continue;
      const body = m[2];
      const title = decodeEntities((body.match(/cardCurso__body__title"[^>]*>([\s\S]*?)<\/h3>/) || [])[1] || '')
        .replace(/<[^>]+>/g, '').trim();
      const catName = decodeEntities((body.match(/cardCurso__body__category"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '')
        .replace(/<[^>]+>/g, '').trim();
      const horas = (body.match(/(\d+)\s*Horas?\s*a\s*(\d+)\s*Horas?/i) || []);
      if (courses.has(slug)) continue;
      courses.set(slug, {
        slug,
        title: cleanText(title) || titleFromSlug(slug),
        duration: horas.length ? `${horas[1]}h a ${horas[2]}h` : '',
        area: areaForCategory(catName),
      });
    }
  }
  return courses;
}

/**
 * Lista o catálogo inteiro: busca paginada (título/área/carga) +
 * sitemap de apostilas (quais apostilas cada curso tem). A descrição
 * fica para a hora de publicar — é 1 requisição por curso, diluída.
 */
export async function listCourses() {
  const [listing, sitemap] = await Promise.all([loadListing(), loadSitemap()]);

  const slugs = new Set([...listing.keys(), ...sitemap.keys()]);
  const entries = [];
  for (const slug of slugs) {
    const meta = listing.get(slug) || {};
    const e = sitemap.get(slug);
    const apostilas = e
      ? [...e.seqs].sort((a, b) => a - b).map((n) => ({ n, url: e.urls.get(n) }))
      : [{ n: 1, url: '' }];
    entries.push({
      id: `portalidea-${slug}`,
      slug,
      title: meta.title || titleFromSlug(slug),
      area: meta.area || 'profissoes',
      duration: meta.duration || '',
      url: `${BASE}/curso-gratuito-${slug}`,
      provider: PROVIDER,
      source: 'portalidea',
      apostilas,
    });
  }

  log(`  Portal IDEA · ${entries.length} cursos (${listing.size} na busca, ${sitemap.size} com apostila)`);
  return entries;
}

// ============================================================
//  HTML -> texto (para os cursos sem PDF oficial)
// ============================================================

const BLOCK = '\u0000';

export function htmlToPages(html = '') {
  const chunks = html.split(/<div[^>]*class="[^"]*apostila__page[^"]*"[^>]*>/i).slice(1);
  const pages = [];

  for (let chunk of chunks) {
    chunk = chunk.split(/<nav[^>]*class="[^"]*pagination/i)[0];
    chunk = chunk
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<br\s*\/?>/gi, BLOCK)
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, BLOCK)
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '');

    const text = decodeEntities(chunk).replace(/\u00a0/g, ' ');
    const flat = text.replace(/\s+/g, ' ');
    const paras = flat.split(BLOCK).map((p) => p.trim()).filter(Boolean);
    pages.push(tidyPage(paras));
  }

  const out = [];
  for (const page of pages) {
    if (!page.length) continue;
    if (out.length) {
      const last = out[out.length - 1];
      const first = page[0];
      if (!/[.!?;:]$/.test(last) && /^[a-záéíóúâêôãõç]/.test(first)) {
        out[out.length - 1] = `${last} ${first}`;
        page.shift();
      }
    }
    out.push(...page);
  }
  return out;
}

function tidyPage(paras = []) {
  const out = [];
  for (let i = 0; i < paras.length; i++) {
    const p = cleanText(paras[i]);
    if (/^\d+\.$/.test(p) && i + 1 < paras.length) { out.push(`${p} ${cleanText(paras[++i])}`); continue; }
    if (/^[•-]$/.test(p) && i + 1 < paras.length) { out.push(`• ${cleanText(paras[++i])}`); continue; }
    out.push(p);
  }
  return out;
}

// ============================================================
//  texto -> PDF
// ============================================================

const A4 = [595.28, 841.89];
const MARGIN = 56;
const CONTENT_W = A4[0] - MARGIN * 2;
const DARK = rgb(0.12, 0.13, 0.16);
const GRAY = rgb(0.42, 0.45, 0.50);
const ACCENT = rgb(0.42, 0.36, 0.90);

function sanitize(text = '') {
  return String(text)
    .normalize('NFC')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/\u2022/g, '-')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\u00A1-\u00FF]/g, '?');
}

function wrap(text, font, size, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(test, size) <= maxWidth) { line = test; continue; }
    if (line) lines.push(line);
    if (font.widthOfTextAtSize(word, size) <= maxWidth) { line = word; continue; }
    let chunk = '';
    for (const ch of word) {
      const t = chunk + ch;
      if (font.widthOfTextAtSize(t, size) <= maxWidth) chunk = t;
      else { if (chunk) lines.push(chunk); chunk = ch; }
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines;
}

export async function buildApostilaPdf({ title, number, paragraphs }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const courseTitle = sanitize(title);
  const apostila = `Apostila ${number}`;

  doc.setTitle(`${courseTitle} — ${apostila}`);
  doc.setAuthor(PROVIDER);
  doc.setSubject('Curso online gratuito');
  doc.setCreator('Kizuri Courses');

  const cover = doc.addPage(A4);
  cover.drawText('PORTAL IDEA', { x: MARGIN, y: A4[1] - MARGIN - 8, size: 10, font: bold, color: ACCENT });
  cover.drawText('CURSO ONLINE GRATUITO', { x: MARGIN, y: A4[1] - MARGIN - 24, size: 8, font, color: GRAY });

  let ty = A4[1] - MARGIN - 130;
  for (const line of wrap(courseTitle, bold, 28, CONTENT_W)) {
    cover.drawText(line, { x: MARGIN, y: ty, size: 28, font: bold, color: DARK });
    ty -= 36;
  }
  cover.drawText(apostila, { x: MARGIN, y: ty - 6, size: 16, font: bold, color: ACCENT });
  cover.drawLine({ start: { x: MARGIN, y: ty - 36 }, end: { x: MARGIN + 86, y: ty - 36 }, thickness: 3, color: ACCENT });
  cover.drawText(`${BASE}/curso-gratuito-${normTitle(title)}`, { x: MARGIN, y: MARGIN + 18, size: 8, font, color: GRAY });

  let page = doc.addPage(A4);
  let y = A4[1] - MARGIN - 38;
  const newPage = () => { page = doc.addPage(A4); y = A4[1] - MARGIN - 38; };
  const ensure = (needed) => { if (y - needed < MARGIN + 32) newPage(); };

  for (const para of paragraphs) {
    const text = sanitize(para);
    if (!text) continue;
    const isBullet = text.startsWith('• ');
    const body = isBullet ? text.slice(2) : text;
    const size = 11;
    const lineHeight = 16.5;
    const indent = isBullet ? 14 : 0;
    const lines = wrap(body, font, size, CONTENT_W - indent);
    ensure(lines.length * lineHeight + 8);
    if (isBullet) page.drawText('•', { x: MARGIN, y, size, font: bold, color: ACCENT });
    for (const line of lines) {
      page.drawText(line, { x: MARGIN + indent, y, size, font, color: DARK });
      y -= lineHeight;
    }
    y -= 8;
  }

  const pages = doc.getPages();
  for (let i = 1; i < pages.length; i++) {
    const p = pages[i];
    p.drawText(sanitize(`${title} · ${apostila}`), { x: MARGIN, y: A4[1] - MARGIN - 12, size: 8.5, font: bold, color: GRAY });
    p.drawLine({ start: { x: MARGIN, y: A4[1] - MARGIN - 20 }, end: { x: A4[0] - MARGIN, y: A4[1] - MARGIN - 20 }, thickness: 0.6, color: rgb(0.85, 0.86, 0.90) });
    p.drawText('Portal IDEA · portalidea.com.br', { x: MARGIN, y: MARGIN - 18, size: 8, font, color: GRAY });
    p.drawText(`página ${i}`, { x: A4[0] - MARGIN - font.widthOfTextAtSize(`página ${i}`, 8), y: MARGIN - 18, size: 8, font, color: GRAY });
  }

  return Buffer.from(await doc.save());
}

// ============================================================
//  Apostilas de um curso (PDF real; senão gerado do HTML)
// ============================================================

export async function coursePdfs(course = {}) {
  const title = course.title || 'Curso';
  const nm = normTitle(title);
  const list = Array.isArray(course.apostilas) && course.apostilas.length
    ? course.apostilas
    : [{ n: 1, url: '' }, { n: 2, url: '' }, { n: 3, url: '' }, { n: 4, url: '' }];

  // Curso sabidamente sem PDF oficial: no CI não há como montar o texto.
  if (course.pdfOk === false && HTML_FALLBACK === false) {
    return { pdfs: [], duration: course.duration, description: course.description };
  }

  const pdfs = [];
  const errors = [];   // falhas que podem ser passageiras (403/429/5xx)
  for (const ap of list) {
    const n = ap.n;
    let real = null;
    try {
      real = await fetchRealPdf(`${BASE}/apostila-arquivo/${nm}-apostila${String(n).padStart(2, '0')}.pdf`);
    } catch (e) {
      errors.push(e);
      warn(`portalidea pdf ${n} de "${title}": ${e.message}`);
      continue;
    }
    if (real) {
      pdfs.push({ name: `Apostila ${n} - ${title}`, buffer: real, real: true });
      log(`    PDF oficial: Apostila ${n} (${(real.length / 1024).toFixed(0)} KB)`);
      continue;
    }
    // Sem PDF oficial: monta a partir do texto da página — mas só quando
    // a máquina alcança as páginas do site (no CI elas são bloqueadas).
    if (HTML_FALLBACK === false) {
      warn(`portalidea apostila ${n} de "${title}": sem PDF oficial`);
      continue;
    }
    if (!ap.url) { warn(`portalidea apostila ${n} de "${title}": sem url`); continue; }
    try {
      const html = await fetchText(ap.url);
      const paragraphs = htmlToPages(html);
      if (!paragraphs.length) { warn(`portalidea apostila ${n} de "${title}": sem texto`); continue; }
      const buffer = await buildApostilaPdf({ title, number: n, paragraphs });
      pdfs.push({ name: `Apostila ${n} - ${title}`, buffer });
      log(`    PDF gerado: Apostila ${n} (${(buffer.length / 1024).toFixed(0)} KB, ${paragraphs.length} parágrafos)`);
    } catch (e) {
      errors.push(e);
      warn(`portalidea apostila ${n} de "${title}":`, e.message);
    }
  }

  // Nada saiu e houve bloqueio de rede: não é "curso sem PDF", é para
  // tentar de novo — senão o curso seria marcado como pulado à toa.
  if (!pdfs.length && errors.length) {
    const e = new Error(`fonte indisponível (${errors[0].message}) — tento de novo depois`);
    e.code = 'TRANSIENT';
    throw e;
  }

  return { pdfs, duration: course.duration, description: course.description };
}

/**
 * Existe PDF oficial para a apostila `n`? Só baixa 1 KB (Range), para
 * dar para checar os ~3.000 cursos sem gastar banda.
 */
export async function probePdf(title, n = 1) {
  const nm = normTitle(title);
  const url = `${BASE}/apostila-arquivo/${nm}-apostila${String(n).padStart(2, '0')}.pdf`;
  try {
    const res = await fetchRetry(url, 'application/pdf', 4, { Range: 'bytes=0-1023' });
    await res.arrayBuffer();
    return true;
  } catch (e) {
    if (e.status === 404 || e.status === 410) return false;
    throw e;
  }
}

/** Descrição/carga do curso (1 requisição, só na hora de publicar). */
export async function courseDetails(course = {}) {
  if (course.description) return null;
  try {
    const meta = await fetchCourseMeta(course.slug);
    return { description: meta.description || '', duration: meta.duration || '' };
  } catch (e) {
    warn(`portalidea meta ${course.slug}:`, e.message);
    return null;
  }
}
