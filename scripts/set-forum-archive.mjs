// ============================================================
//  Ajusta o auto-arquivamento dos fóruns do Catálogo.
//
//  O Discord só permite 1000 tópicos ativos por servidor. Com um
//  catálogo grande, os posts precisam arquivar sozinhos para não
//  travar a publicação. Aqui cada fórum fica com 60 minutos.
//
//  Rode:  node scripts/set-forum-archive.mjs [minutos]
//  (arquivar NÃO apaga nada: o post continua acessível pelo /curso
//   e pelo "mostrar arquivados" do fórum.)
// ============================================================
import fs from 'node:fs';
import { TOKEN, GUILD_ID } from '../src/config.js';

const minutes = Number(process.argv[2]) || 60;
const allowed = [60, 1440, 4320, 10080];
if (!allowed.includes(minutes)) {
  console.error(`minutos precisa ser um de: ${allowed.join(', ')}`);
  process.exit(1);
}

const state = JSON.parse(fs.readFileSync('server-state.json', 'utf8'));
const forums = Object.entries(state.forums || {});
if (!forums.length) { console.error('server-state.json sem fóruns'); process.exit(1); }

const H = { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let ok = 0;
for (const [key, id] of forums) {
  const res = await fetch(`https://discord.com/api/v10/channels/${id}`, {
    method: 'PATCH', headers: H, body: JSON.stringify({ default_auto_archive_duration: minutes }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok) { ok++; console.log(`  ✔ ${key}`); }
  else console.log(`  ! ${key}: ${body.message || res.status}`);
  await sleep(300);
}
console.log(`\nPRONTO: ${ok}/${forums.length} fórum(ns) com auto-arquivamento em ${minutes} min.`);
