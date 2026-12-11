// ============================================================
//  Fonte: GINEAD — ginead.com.br
//
//  Cursos livres gratuitos. A apostila é PDF de verdade e fica
//  em /storage/files (link público). Para descobrir o link é
//  preciso estar logado e matriculado no curso — a matrícula é
//  gratuita e feita aqui, uma vez por curso.
//
//  Dois formatos:
//   - apostila única do curso ("Apostila - Estudo Complementar")
//   - uma apostila por aula (A1, A2, ...)
//
//  O material é baixado inteiro, sem alterar nada.
// ============================================================
import { areaForGinead } from '../config.js';
import { cleanText, decodeEntities, sleep } from '../util.js';
import { log, warn } from '../logger.js';

const BASE = 'https://www.ginead.com.br';
const UA = 'KizuriCoursesBot/1.0 (catalogo educacional PT-BR)';
const USER = process.env.EVG_USER || '';
const PASS = process.env.EVG_PASS || '';
const MAX_PDFS = 16;
const MAX_PDF_MB = 150;

// Categorias reais do site. "outras-areas" fica por último: se um
// curso aparecer em outra categoria, a categoria específica ganha.
const CATEGORIES = [
  'administracao',
  'comunicacao-e-marketing',
  'construcao-civil',
  'contabilidade-e-economia',
  'design',
  'direito',
  'educacao',
  'eletricidade-e-eletronica',
  'gastronomia',
  'idiomas',
  'inclusao-social',
  'informatica',
  'mecanica-e-industria',
  'meio-ambiente',
  'profissoes',
  'recursos-humanos',
  'saude-e-bem-estar',
  'seguranca-no-trabalho',
  'turismo-e-hotelaria',
  'outras-areas',
];

// ---------- HTTP com cookie jar ----------

const jar = new Map();
const jarHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

function absorb(res) {
  const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const semi = c.indexOf(';');
    const pair = semi >= 0 ? c.slice(0, semi) : c;
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

async function req(url, opts = {}) {
  const headers = { 'User-Agent': UA, ...(opts.headers || {}) };
  if (jar.size) headers.Cookie = jarHeader();
  const res = await fetch(url, { ...opts, headers, redirect: 'manual' });
  absorb(res);
  return res;
}

async function follow(url, opts = {}, max = 12) {
  let u = url;
  let method = opts.method || 'GET';
  let body = opts.body;
  for (let i = 0; i < max; i++) {
    const res = await req(u, { method, body, headers: opts.headers });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location');
      if (!loc) return res;
      u = new URL(loc, u).href;
      if (res.status === 303) { method = 'GET'; body = undefined; }
      continue;
    }
    try { res.__url = u; } catch { /* noop */ }
    return res;
  }
  throw new Error('too many redirects');
}

async function getText(url, opts = {}) {
  const res = await follow(url, opts);
  return { res, html: await res.text() };
}

// ---------- login ----------

let logged = false;

async function login() {
  if (logged) return;
  if (!USER || !PASS) throw new Error('faltam EVG_USER/EVG_PASS no .env');
  const { html } = await getText(`${BASE}/entrar`);
  const csrf = (html.match(/name='csrf' value='([a-f0-9]+)'/) || [])[1];
  if (!csrf) throw new Error('ginead: csrf não encontrado');
  const res = await follow(`${BASE}/entrar/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Referer: `${BASE}/entrar`,
    },
    body: new URLSearchParams({ csrf, email: USER, password: PASS, remember: 'on' }).toString(),
  });
  const body = await res.text();
  if (!/"redirect"/.test(body)) throw new Error('ginead: login falhou');
  logged = true;
  log('  GINEAD · logado');
}

// ---------- catálogo ----------

/** Lista os cursos de todas as categorias, já no formato do catálogo. */
export async function listCourses() {
  await login();
  const seen = new Map();
  for (const cat of CATEGORIES) {
    const { html } = await getText(`${BASE}/cursos/de/${cat}`);
    // Cada card é um <article>. Extrai o link e o título de dentro dele
    // (o regex global antigo perdia cards quando havia atributos extras).
    for (const card of html.split(/<article\b/i).slice(1)) {
      const slug = (card.match(/href="https:\/\/www\.ginead\.com\.br\/curso\/([a-z0-9-]+)"/) || [])[1];
      const raw = (card.match(/<p class="courses__title">([^<]+)<\/p>/) || [])[1];
      if (!slug || !raw) continue;
      if (seen.has(slug)) continue;
      const title = cleanText(decodeEntities(raw)).slice(0, 240);
      if (!title) continue;
      seen.set(slug, {
        id: `ginead-${slug}`,
        slug,
        title,
        area: areaForGinead(slug, cat),
        categoria: cat,
        url: `${BASE}/curso/${slug}`,
        provider: 'GINEAD',
        source: 'ginead',
      });
    }
    await sleep(120);
  }
  return [...seen.values()];
}

// ---------- matrícula + apostila ----------

async function enroll(slug) {
  const mat = await getText(`${BASE}/matricula/${slug}`);
  // Já matriculado (ou curso não exige matrícula) — segue para o AVA.
  if (mat.res.__url && mat.res.__url.includes('/ava')) return true;
  const ativar = (mat.html.match(/data-uri="([^"]*\/ativar-gratis)"/) || [])[1];
  if (!ativar) return true;
  const res = await follow(ativar, {
    method: 'POST',
    headers: { Referer: `${BASE}/matricula/${slug}` },
  });
  const body = await res.text();
  return /"redirect"/.test(body);
}

/** Extrai os links de aula da barra lateral (título + href). */
function sidebarItems(html = '', slug = '') {
  const out = [];
  const seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*>/g)) {
    const tag = m[0];
    const href = (tag.match(/href="([^"]*)"/) || [])[1];
    const title = (tag.match(/title="([^"]*)"/) || [])[1];
    if (!href || !href.includes(`/ava/curso/${slug}`)) continue;
    if (!title || !/^Aula\b/i.test(decodeEntities(title))) continue;
    const h = decodeEntities(href);
    if (seen.has(h)) continue;
    seen.add(h);
    out.push({ href: h, title: cleanText(decodeEntities(title)) });
  }
  return out;
}

/** Todos os PDFs citados numa página do AVA. */
function pdfLinks(html = '') {
  const out = new Set();
  for (const m of html.matchAll(/https:\/\/www\.ginead\.com\.br\/storage\/files\/[^"'\s<>]+\.pdf/gi)) {
    out.add(m[0]);
  }
  for (const m of html.matchAll(/pdfView\/web\/viewer\.html\?file=([^"&]+)/gi)) {
    out.add(decodeEntities(m[1]));
  }
  return [...out];
}

async function fetchPdf(url, name) {
  try {
    const res = await follow(url);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_PDF_MB * 1024 * 1024) { warn('ginead pdf grande demais, pulando:', len); return null; }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length < 1024) return null;
    if (!(/pdf/i.test(ct) || buf.subarray(0, 5).toString('latin1') === '%PDF-')) return null;
    return { name: name.replace(/\.pdf$/i, '').slice(0, 100) || 'apostila', buffer: buf };
  } catch (e) {
    warn('ginead pdf:', e.message);
    return null;
  }
}

async function courseInfo(course) {
  try {
    const { html } = await getText(course.url);
    const horas = (html.match(/(\d+)\s*horas?/i) || [])[1];
    const meta = (html.match(/<meta name="description" content="([^"]*)"/i) || [])[1] || '';
    return {
      duration: horas ? `${horas}h` : '',
      description: cleanText(decodeEntities(meta)).slice(0, 800),
    };
  } catch {
    return { duration: '', description: '' };
  }
}

/**
 * Baixa as apostilas de um curso do GINEAD. Recebe o objeto do
 * catálogo (precisa de slug e title). Retorna { pdfs, duration, description }.
 */
export async function coursePdfs(course) {
  await login();
  await enroll(course.slug);
  const { res, html } = await getText(`${BASE}/ava/curso/${course.slug}`);
  if (!res.__url || !res.__url.includes(`/ava/curso/${course.slug}`)) {
    warn('ginead ava não abriu:', course.slug);
    return { pdfs: [], duration: '', description: '' };
  }

  const info = await courseInfo(course);
  const items = sidebarItems(html, course.slug);
  const apostila = items.find((i) => /apostila/i.test(i.title) || /\/apostila/i.test(i.href));
  const pdfs = [];
  const seen = new Set();

  const add = async (url, name) => {
    if (pdfs.length >= MAX_PDFS) return;
    const key = decodeURIComponent(url.split('?')[0]);
    if (seen.has(key)) return;
    seen.add(key);
    const pdf = await fetchPdf(url, name);
    if (pdf) {
      pdfs.push(pdf);
      log(`    PDF: ${pdf.name} (${(pdf.buffer.length / 1048576).toFixed(1)} MB)`);
    }
    await sleep(180);
  };

  if (apostila) {
    // Apostila única do curso: páginas de "Estudo Complementar".
    const page = await getText(apostila.href);
    for (const u of pdfLinks(page.html)) await add(u, course.title);
  } else {
    // Uma apostila por aula: varre as aulas da barra lateral.
    const currentTitle = items.find((i) => i.href === res.__url)?.title || 'Apostila';
    for (const u of pdfLinks(html)) await add(u, currentTitle);
    for (const it of items) {
      if (pdfs.length >= MAX_PDFS) break;
      if (/apostila/i.test(it.title) || /\/apostila/i.test(it.href)) continue;
      if (it.href === res.__url) continue;
      const page = await getText(it.href);
      for (const u of pdfLinks(page.html)) await add(u, it.title);
      await sleep(120);
    }
  }

  return { pdfs, duration: info.duration, description: info.description };
}
