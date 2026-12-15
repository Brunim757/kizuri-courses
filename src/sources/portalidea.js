// ============================================================
//  Fonte: Portal IDEA — portalidea.com.br
//
//  Curso livre gratuito de escrita literária e criativa.
//  O site chama as apostilas de "PDF", mas entrega o conteúdo
//  como HTML (uma página por módulo). Aqui o texto oficial é
//  extraído e montado em um PDF limpo, pronto para anexar no
//  Discord — assim o curso também entra na regra "só com PDF".
//
//  Não há login, matrícula ou download: a página da apostila é
//  pública e o material é o mesmo para todo mundo.
// ============================================================
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { cleanText, decodeEntities } from '../util.js';
import { log, warn } from '../logger.js';

const BASE = 'https://portalidea.com.br';
const COURSE_URL = `${BASE}/curso-gratuito-escrita-literaria-e-criativa`;
const COURSE_ID = 'portalidea-escrita-literaria-e-criativa';
const COURSE_SLUG = 'escrita-literaria-e-criativa';
const APOSTILAS = [1, 2, 3, 4];
const UA = 'KizuriCoursesBot/1.0 (catalogo educacional PT-BR)';

const apostilaUrl = (n) => `${BASE}/apostila/1111/${n}/apostila-${n}/${COURSE_SLUG}`;

const DESCRIPTION =
  'Curso online gratuito de escrita literária e criativa: gêneros literários, personagens, enredo, estilo, planejamento, revisão e publicação. ' +
  'Material em 4 apostilas, para quem quer começar a escrever um livro.';

/** Lista o curso. É uma fonte pequena e curada: um curso, quatro apostilas. */
export async function listCourses() {
  return [{
    id: COURSE_ID,
    slug: COURSE_SLUG,
    title: 'Escrita Literária e Criativa',
    area: 'comunicacao',
    url: COURSE_URL,
    provider: 'Portal IDEA',
    source: 'portalidea',
    duration: '2h a 280h',
    description: DESCRIPTION,
  }];
}

// ---------- HTML -> texto ----------

const BLOCK = '\u0000';

function htmlToPages(html = '') {
  // Cada módulo tem uma ou mais "páginas" (pagina-0, pagina-1...).
  const chunks = html.split(/<div[^>]*class="[^"]*apostila__page[^"]*"[^>]*>/i).slice(1);
  const pages = [];

  for (let chunk of chunks) {
    // A última página traz a paginação e o rodapé do site; corta fora.
    chunk = chunk.split(/<nav[^>]*class="[^"]*pagination/i)[0];
    chunk = chunk
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<br\s*\/?>/gi, BLOCK)
      .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, BLOCK)
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '');

    const text = decodeEntities(chunk).replace(/\u00a0/g, ' ');
    // O HTML quebra linhas no meio dos parágrafos; só BLOCK separa parágrafos.
    const flat = text.replace(/\s+/g, ' ');
    const paras = flat.split(BLOCK).map((p) => p.trim()).filter(Boolean);
    pages.push(tidyPage(paras));
  }

  // Junta frases que a paginação do site cortou no meio (ex.: "pela" / "verdade").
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
    if (/^\d+\.$/.test(p) && i + 1 < paras.length) {
      out.push(`${p} ${cleanText(paras[++i])}`);
      continue;
    }
    if (/^[•-]$/.test(p) && i + 1 < paras.length) {
      out.push(`• ${cleanText(paras[++i])}`);
      continue;
    }
    out.push(p);
  }
  return out;
}

// ---------- texto -> PDF ----------

const A4 = [595.28, 841.89];
const MARGIN = 56;
const CONTENT_W = A4[0] - MARGIN * 2;
const DARK = rgb(0.12, 0.13, 0.16);
const GRAY = rgb(0.42, 0.45, 0.50);
const ACCENT = rgb(0.42, 0.36, 0.90);

/** Troca caracteres que a fonte padrão (WinAnsi) não conhece. */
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
    // Palavra maior que a linha: quebra no caractere.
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

async function buildApostilaPdf({ title, number, paragraphs }) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const courseTitle = sanitize(title);
  const apostila = `Apostila ${number}`;

  doc.setTitle(`${courseTitle} — ${apostila}`);
  doc.setAuthor('Portal IDEA');
  doc.setSubject('Curso online gratuito de escrita literária e criativa');
  doc.setCreator('Kizuri Courses');

  // Capa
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

  const intro = [
    'Material oficial do curso, organizado em 4 apostilas.',
    'Gêneros literários, personagens, enredo, estilo, planejamento, revisão e publicação.',
    'Para quem quer começar a escrever um livro.',
  ];
  ty -= 80;
  for (const line of intro) {
    for (const wrapped of wrap(line, font, 11, CONTENT_W - 40)) {
      cover.drawText(wrapped, { x: MARGIN, y: ty, size: 11, font, color: DARK });
      ty -= 17;
    }
    ty -= 6;
  }

  cover.drawText(COURSE_URL, { x: MARGIN, y: MARGIN + 18, size: 8, font, color: GRAY });

  // Conteúdo
  let page = doc.addPage(A4);
  let y = A4[1] - MARGIN - 38;

  const newPage = () => {
    page = doc.addPage(A4);
    y = A4[1] - MARGIN - 38;
  };

  const ensure = (needed) => {
    if (y - needed < MARGIN + 32) newPage();
  };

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
    if (isBullet) {
      page.drawText('•', { x: MARGIN, y, size, font: bold, color: ACCENT });
    }
    for (const line of lines) {
      page.drawText(line, { x: MARGIN + indent, y, size, font, color: DARK });
      y -= lineHeight;
    }
    y -= 8;
  }

  // Cabeçalho e rodapé de todas as páginas de conteúdo.
  const pages = doc.getPages();
  for (let i = 1; i < pages.length; i++) {
    const p = pages[i];
    p.drawText(sanitize(`${courseTitle} · ${apostila}`), {
      x: MARGIN, y: A4[1] - MARGIN - 12, size: 8.5, font: bold, color: GRAY,
    });
    p.drawLine({
      start: { x: MARGIN, y: A4[1] - MARGIN - 20 },
      end: { x: A4[0] - MARGIN, y: A4[1] - MARGIN - 20 },
      thickness: 0.6, color: rgb(0.85, 0.86, 0.90),
    });
    p.drawText('Portal IDEA · portalidea.com.br', {
      x: MARGIN, y: MARGIN - 18, size: 8, font, color: GRAY,
    });
    p.drawText(`página ${i}`, {
      x: A4[0] - MARGIN - font.widthOfTextAtSize(`página ${i}`, 8),
      y: MARGIN - 18, size: 8, font, color: GRAY,
    });
  }

  return Buffer.from(await doc.save());
}

// ---------- API da fonte ----------

/**
 * Baixa o material do curso e devolve as 4 apostilas em PDF.
 * O objeto `course` vem do catálogo; só o título é usado.
 */
export async function coursePdfs(course = {}) {
  const title = course.title || 'Escrita Literária e Criativa';
  const pdfs = [];

  for (const n of APOSTILAS) {
    try {
      const res = await fetch(apostilaUrl(n), {
        headers: { 'User-Agent': UA, Accept: 'text/html' },
      });
      if (!res.ok) { warn(`portalidea apostila ${n}: http ${res.status}`); continue; }
      const html = await res.text();
      const paragraphs = htmlToPages(html);
      if (!paragraphs.length) { warn(`portalidea apostila ${n}: sem texto`); continue; }

      const buffer = await buildApostilaPdf({ title, number: n, paragraphs });
      if (!buffer.length || buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
        warn(`portalidea apostila ${n}: PDF inválido`);
        continue;
      }
      pdfs.push({ name: `Apostila ${n} - ${title}`, buffer });
      log(`    PDF: Apostila ${n} (${(buffer.length / 1024).toFixed(0)} KB, ${paragraphs.length} parágrafos)`);
    } catch (e) {
      warn(`portalidea apostila ${n}:`, e.message);
    }
  }

  return { pdfs, duration: '2h a 280h', description: DESCRIPTION };
}