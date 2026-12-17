// ============================================================
//  Descobre quais cursos têm PDF oficial no Portal IDEA.
//
//  O CI só consegue baixar os PDFs estáticos (as páginas do site são
//  bloqueadas para IP de datacenter). Saber de antemão quem tem PDF
//  evita o CI perder tempo tentando o que não existe.
//
//  Rode:  node scripts/check-pdfs.mjs [--limite=N]
//  Retomável: pula quem já foi checado (campo pdfOk no catálogo).
// ============================================================
import { all, flush, upsertCourses } from '../src/db.js';
import { probePdf } from '../src/sources/portalidea.js';
import { log, warn } from '../src/logger.js';

const args = process.argv.slice(2);
const limit = Number((args.find((a) => a.startsWith('--limite=')) || '').split('=')[1]) || Infinity;

const todo = all().filter((c) => c.source === 'portalidea' && c.pdfOk === undefined);
log(`Portal IDEA: ${todo.length} curso(s) sem checagem de PDF`);

let done = 0, ok = 0, sem = 0, fails = 0;
for (const c of todo) {
  if (done >= limit) break;
  try {
    const has = await probePdf(c.title, 1);
    upsertCourses([{ id: c.id, pdfOk: has }]);
    has ? ok++ : sem++;
    fails = 0;
  } catch (e) {
    fails++;
    warn(`  ${c.slug}: ${e.message}`);
    if (fails >= 20) { warn('muitas falhas seguidas — rode de novo depois'); break; }
  }
  if (++done % 50 === 0) { flush(); log(`  ${done}/${todo.length} · com PDF ${ok} · sem ${sem}`); }
}

flush();
log(`fim: ${done} checados · com PDF ${ok} · sem PDF ${sem}`);