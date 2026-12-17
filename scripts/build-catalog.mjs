// Atualiza data/catalog.json sem publicar nada.
//   node scripts/build-catalog.mjs
// (as três fontes; o Portal IDEA só roda com rede residencial)
import { refreshCatalog } from '../src/discord/publish.js';
import { flush, stats } from '../src/db.js';
import { log } from '../src/logger.js';

const r = await refreshCatalog();
flush();
log(`catálogo salvo: ${JSON.stringify(stats())}`);
process.exit(r.added >= 0 ? 0 : 1);