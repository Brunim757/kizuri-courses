// ============================================================
//  Catálogo em disco. Leve de propósito: cada curso é só o
//  metadado + o status de publicação (nunca guarda PDF aqui).
//  A "durabilidade" mora no post do Discord, não no bot.
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './config.js';
import { norm } from './util.js';

const FILE = path.join(dataDir, 'catalog.json');
let state = { courses: {} };

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (raw && raw.courses) state = raw;
  } catch {
    state = { courses: {} };
  }
}
load();

let saveTimer = null;
export function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, FILE);
}
function touch() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 1500);
  if (saveTimer.unref) saveTimer.unref();
}

// Campos de metadado (atualizáveis) — os de status abaixo nunca são sobrescritos.
const META = ['oferta', 'curso', 'title', 'area', 'tematica', 'duration', 'description', 'slug', 'url', 'provider', 'source', 'categoria', 'apostilas', 'pdfOk', 'metaTried'];

export function upsertCourses(list = []) {
  let added = 0;
  for (const c of list) {
    if (!c?.id) continue;
    const cur = state.courses[c.id];
    if (!cur) { state.courses[c.id] = { ...c }; added++; }
    else for (const k of META) if (c[k] !== undefined) cur[k] = c[k];
  }
  if (list.length) touch();
  return added;
}

export function markPublished(id, { forum, thread, pages = 0 } = {}) {
  const c = state.courses[id];
  if (!c) return;
  Object.assign(c, { forum, thread, pages, published: true, error: null, published_at: Date.now() });
  touch();
}

/** Limpa o status de publicação (quando os posts do Discord são apagados). */
export function resetPublished() {
  let n = 0;
  for (const c of all()) {
    if (!c.thread && !c.forum && !c.published) continue;
    delete c.thread; delete c.forum; delete c.pages;
    delete c.published; delete c.published_at;
    n++;
  }
  if (n) touch();
  return n;
}

export function markTried(id, { error = null, pages } = {}) {
  const c = state.courses[id];
  if (!c) return;
  c.tried_at = Date.now();
  c.tries = (c.tries || 0) + 1;
  c.error = error;
  if (pages != null) c.pages = pages;
  touch();
}

/** Curso sem PDF: não vira post e não é tentado de novo. */
export function markSkipped(id, reason = 'sem PDF') {
  const c = state.courses[id];
  if (!c) return;
  c.skipped = true;
  c.skip_reason = reason;
  c.tried_at = Date.now();
  touch();
}

/** Remove do catálogo os cursos que atendem ao filtro (ex.: "Eixo N"). */
export function removeWhere(predicate) {
  let n = 0;
  for (const id of Object.keys(state.courses)) {
    if (predicate(state.courses[id])) { delete state.courses[id]; n++; }
  }
  if (n) touch();
  return n;
}

/** Tira do catálogo o que sumiu da fonte — mas nunca apaga curso já publicado.
 *  Se `source` for informado, mexe só nos cursos daquela fonte. */
export function pruneMissing(ids, source = null) {
  const keep = new Set(ids);
  let n = 0;
  for (const id of Object.keys(state.courses)) {
    const c = state.courses[id];
    if (source && (c.source || 'evg') !== source) continue;
    if (!keep.has(id) && !c.thread) { delete state.courses[id]; n++; }
  }
  if (n) touch();
  return n;
}

export const all = () => Object.values(state.courses);
export const get = (id) => state.courses[id] || null;
export const pending = () => all().filter((c) => !c.thread && !c.skipped);
export const byArea = (area) => all().filter((c) => c.area === area);

export function search(term, limit = 25) {
  const words = norm(term).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return all()
    .filter((c) => c.thread) // só cursos que já têm post
    .map((c) => ({ c, s: score(norm(c.title || ''), words) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.c);
}

function score(title, words) {
  let s = 0;
  for (const w of words) {
    if (!title.includes(w)) return 0;
    s += title.startsWith(w) ? 3 : title.includes(` ${w}`) ? 2 : 1;
  }
  return s;
}

export function stats() {
  const list = all();
  const byAreaCount = {};
  let published = 0, pages = 0, skipped = 0;
  for (const c of list) {
    byAreaCount[c.area] = (byAreaCount[c.area] || 0) + 1;
    if (c.thread) published++;
    if (c.skipped && !c.thread) skipped++;
    pages += c.pages || 0;
  }
  return { total: list.length, published, skipped, pages, byArea: byAreaCount };
}
