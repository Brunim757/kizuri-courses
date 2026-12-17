// ============================================================
//  Completa o catálogo do Portal IDEA com descrição e carga horária.
//
//  O CI não consegue ler as páginas do Portal IDEA (IP de datacenter
//  é bloqueado), então esses dados são buscados aqui, uma vez, e
//  ficam salvos em data/catalog.json. Depois o CI só baixa os PDFs
//  (arquivos estáticos, que nunca são bloqueados) e posta.
//
//  Rode:  node scripts/enrich-catalog.mjs [--limite=N]
//  Retomável: pode parar e rodar de novo, pula o que já tem descrição.
// ============================================================
import { all, flush, upsertCourses } from '../src/db.js';
import { fetchCourseMeta } from '../src/sources/portalidea.js';
import { log, warn } from '../src/logger.js';

const args = process.argv.slice(2);
const limit = Number((args.find((a) => a.startsWith('--limite=')) || '').split('=')[1]) || Infinity;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const todo = all().filter((c) => c.source === 'portalidea' && !c.metaTried && !(c.description && c.duration));
log(`Portal IDEA: ${todo.length} curso(s) sem descrição/carga`);

let done = 0;
let fails = 0;
for (const c of todo) {
  if (done >= limit) break;
  try {
    const meta = await fetchCourseMeta(c.slug);
    upsertCourses([{
      id: c.id,
      description: meta.description || c.description || '',
      duration: meta.duration || c.duration || '',
      metaTried: true,
    }]);
    fails = 0;
  } catch (e) {
    if (e.status === 404 || e.status === 410) {
      // Slug do sitemap sem página de curso: não insiste.
      upsertCourses([{ id: c.id, metaTried: true }]);
      fails = 0;
    } else {
      fails++;
      warn(`  ${c.slug}: ${e.message}`);
      if (fails >= 20) {
        warn('muitas falhas seguidas — pare e rode de novo mais tarde');
        break;
      }
    }
  }
  if (++done % 50 === 0) {
    flush();
    log(`  ${done}/${todo.length} …`);
  }
}

flush();
log(`fim: ${done} processados`);