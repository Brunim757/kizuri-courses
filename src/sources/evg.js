// ============================================================
//  Fonte: Escola Virtual de Governo (ENAP) — escolavirtual.gov.br
//
//  O material de verdade (apostila em PDF) fica no Moodle (mooc41),
//  atrás de inscrição. Com a conta do projeto:
//    1) login na API
//    2) descobre a URL do Moodle (inscrição existente)
//    3) SSO (clientid=18) e abre o curso no Moodle
//    4) acha os PDFs das apostilas e baixa cada um (cookies da sessão)
//
//  Este é o ÚNICO pedaço reaproveitado do projeto antigo — ele funciona.
// ============================================================
import { areaFor } from '../config.js';
import { cleanText, decodeEntities, sleep } from '../util.js';
import { log, warn } from '../logger.js';

const API = 'https://api-evg.enap.gov.br/v1';
const UA = 'KizuriCoursesBot/1.0 (catalogo educacional PT-BR)';
const MOODLE_CLIENTID = 18;
const MAX_PDFS = 8;
const MAX_PDF_MB = 150;

const USER = process.env.EVG_USER || '';
const PASS = process.env.EVG_PASS || '';

// ---------- HTTP com cookie jar (Moodle) ----------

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

async function apiJson(path, token) {
  for (let i = 0; i < 4; i++) {
    try {
      const headers = { Accept: 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await req(`${API}${path}`, { headers });
      if (res.status === 401 && token) { auth = null; token = (await ensureAuth()).token; continue; }
      if (res.status === 429 || res.status >= 500) { await sleep(1200 * (i + 1)); continue; }
      if (!res.ok) throw new Error(`http ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i === 3) throw e;
      await sleep(800 * (i + 1));
    }
  }
  return null;
}

// ---------- conta do projeto ----------

let auth = null;

async function ensureAuth() {
  if (auth && Date.now() < auth.exp - 60000) return auth;
  if (!USER || !PASS) throw new Error('faltam EVG_USER/EVG_PASS no .env');
  const res = await req(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: 'https://www.escolavirtual.gov.br' },
    body: JSON.stringify({ tx_login_usuario: USER, tx_senha_usuario: PASS }),
  });
  if (!res.ok) throw new Error(`login http ${res.status}`);
  const d = await res.json();
  if (!d?.access_token) throw new Error('login sem token');
  auth = { token: d.access_token, idPessoa: d.user?.id_usuario, exp: Date.now() + (d.expires_in || 900) * 1000 };
  log(`  EVG · logado como ${d.user?.tx_login_usuario} (id_pessoa ${auth.idPessoa})`);
  return auth;
}

let inscCache = null;
async function inscricoes() {
  if (inscCache) return inscCache;
  const { token } = await ensureAuth();
  const all = [];
  for (let page = 1; page <= 30; page++) {
    const d = await apiJson(`/aluno/inscricoes?limit=100&page=${page}`, token);
    const data = d?.data || [];
    if (!data.length) break;
    all.push(...data);
    const meta = d.meta || {};
    if ((meta.limit && data.length < meta.limit) || (meta.total != null && all.length >= meta.total)) break;
    await sleep(150);
  }
  inscCache = all;
  return inscCache;
}

export { openMoodle, moodleUrlFor, collectPdfLinks, parseActivities, findPdfLinks, follow };

/** Lista as inscrições ativas da conta, já no formato do catálogo. */
export async function listEnrolled({ includeEixos = false } = {}) {
  await ensureAuth();
  const insc = await inscricoes();
  const seen = new Set();
  const out = [];
  for (const x of insc) {
    if ((x.tp_situacao_curso || 'A') !== 'A') continue;
    const id = `evg-${x.id_curso}`;
    if (seen.has(id)) continue;
    const title = cleanText(x.tx_nome_curso || '').slice(0, 240);
    if (!title) continue;
    if (!includeEixos && /^eixo\s*\d/i.test(title)) continue; // módulos de programa ("Eixo 1...") não têm material próprio
    seen.add(id);
    const tematica = x.tx_nome_tematica_curso || '';
    out.push({
      id,
      oferta: Number(x.id_oferta),
      curso: Number(x.id_curso),
      title,
      area: areaFor(tematica, title),
      tematica,
      duration: x.qt_carga_horaria_oferta ? `${x.qt_carga_horaria_oferta}h` : (x.qt_carga_horaria_curso ? `${x.qt_carga_horaria_curso}h` : ''),
      slug: x.tx_slug || '',
      url: x.tx_slug ? `https://www.escolavirtual.gov.br/curso/${x.tx_slug}` : '',
      provider: 'Escola Virtual de Governo (ENAP)',
      source: 'evg',
    });
  }
  return out;
}

// ---------- Moodle: achar e baixar os PDFs ----------

async function moodleUrlFor(idOferta) {
  const list = await inscricoes();
  const it = list.find((x) => Number(x.id_oferta) === Number(idOferta));
  if (!it) return '';
  const { token } = await ensureAuth();
  const d = await apiJson(`/aluno/inscricoes/${it.id_inscricao}/acessar`, token);
  return d?.url || '';
}

/** Abre o curso no Moodle (SSO) e devolve o HTML da página. */
async function openMoodle(courseUrl) {
  const { token } = await ensureAuth();
  const sso = await apiJson(`/aluno/sso/moodle?clientid=${MOODLE_CLIENTID}&returnurl=${encodeURIComponent(courseUrl)}`, token);
  if (!sso?.url) throw new Error('sso sem url');
  await follow(sso.url);
  const res = await follow(courseUrl);
  return await res.text();
}

// Atividades que podem conter PDF.
const OPEN_TYPES = new Set(['folder', 'resource', 'url', 'book', 'file']);

function parseActivities(html = '') {
  const re = /<a[^>]+href="([^"]*\/mod\/(\w+)\/view\.php\?id=(\d+)[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  const out = [];
  const seen = new Set();
  let m;
  while ((m = re.exec(html))) {
    const [, href, type, id] = m;
    if (!OPEN_TYPES.has(type)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ href: href.replace(/&amp;/g, '&'), type, id });
  }
  return out;
}

function findPdfLinks(html = '') {
  const out = new Set();
  for (const m of String(html).matchAll(/href="([^"]*pluginfile\.php[^"]*)"/gi)) {
    const u = decodeEntities(m[1]);
    if (/\.pdf(\?|$)/i.test(decodeURIComponent(u))) out.add(u);
  }
  return [...out];
}

async function collectPdfLinks(courseHtml) {
  const links = new Set();
  const addFrom = (h) => { for (const u of findPdfLinks(h)) links.add(u); };
  addFrom(courseHtml);
  for (const a of parseActivities(courseHtml)) {
    if (links.size >= 16) break;
    try {
      const res = await follow(a.href);
      const ct = res.headers.get('content-type') || '';
      if (/pdf/i.test(ct)) { links.add(res.__url || a.href); continue; }
      addFrom(await res.text());
    } catch (e) { warn('evg atividade:', a.type, e.message); }
    await sleep(80);
  }
  return [...links];
}

/**
 * Baixa os PDFs (apostilas) de um curso. Retorna
 * [{ name, buffer }] — cada PDF inteiro, sem mexer.
 */
export async function coursePdfs(idOferta) {
  await ensureAuth();
  const moodle = await moodleUrlFor(idOferta);
  if (!moodle) return { pdfs: [], moodle: '' };
  const html = await openMoodle(moodle);
  const links = await collectPdfLinks(html);
  const pdfs = [];
  const seen = new Set();
  for (const u of links) {
    if (pdfs.length >= MAX_PDFS) break;
    const key = decodeURIComponent(u.split('?')[0]);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const res = await follow(u);
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') || '';
      const len = Number(res.headers.get('content-length') || 0);
      if (len > MAX_PDF_MB * 1024 * 1024) { warn('evg pdf grande demais, pulando:', len); continue; }
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length < 1024) continue;
      if (!(/pdf/i.test(ct) || buf.subarray(0, 5).toString('latin1') === '%PDF-')) continue;
      const name = decodeURIComponent(u.split('/').pop().split('?')[0]).replace(/\.pdf$/i, '').slice(0, 80) || 'apostila';
      pdfs.push({ name, buffer: buf });
      log(`    PDF: ${name} (${(buf.length / 1048576).toFixed(1)} MB)`);
      await sleep(250);
    } catch (e) { warn('evg pdf:', e.message); }
  }
  return { pdfs, moodle };
}
