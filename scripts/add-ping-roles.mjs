// ============================================================
//  Cria (ou corrige) os cargos de ping — sem apagar nada.
//
//  São cargos de notificação, sem permissões administrativas:
//    🔔 Ping Cursos     novos cursos publicados
//    📢 Ping Avisos     avisos e novidades do servidor
//    🤝 Ping Parcerias  parcerias e contatos
//
//  Rode:  node scripts/add-ping-roles.mjs
// ============================================================
import fs from 'node:fs';
import { TOKEN, GUILD_ID } from '../src/config.js';

const G = GUILD_ID;
const H = { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PINGS = [
  { key: 'cursos', name: '🔔 Ping Cursos', color: 0x6c5ce7 },
  { key: 'avisos', name: '📢 Ping Avisos', color: 0xfee75c },
  { key: 'parcerias', name: '🤝 Ping Parcerias', color: 0xeb459e },
];

async function api(method, path, body) {
  for (let i = 0; i < 6; i++) {
    const res = await fetch('https://discord.com/api/v10' + path, {
      method, headers: H, body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const j = await res.json().catch(() => ({}));
      await sleep((j.retry_after || 1) * 1000 + 200);
      continue;
    }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* noop */ }
    if (!res.ok) return { ok: false, status: res.status, error: json?.message || text };
    return { ok: true, body: json };
  }
  return { ok: false, status: 429, error: 'rate limit' };
}

async function main() {
  const who = await api('GET', '/users/@me');
  console.log(`# Bot: ${who.body?.username} · servidor ${G}`);

  const roles = (await api('GET', `/guilds/${G}/roles`)).body || [];
  const ids = {};
  let created = 0, kept = 0;

  for (const p of PINGS) {
    const existing = roles.find((r) => r.name === p.name);
    if (existing) {
      const r = await api('PATCH', `/guilds/${G}/roles/${existing.id}`, {
        name: p.name, color: p.color, hoist: false, mentionable: false, permissions: '0',
      });
      if (!r.ok) { console.log(`  ! ${p.name}: ${r.error}`); continue; }
      ids[p.key] = existing.id;
      kept++;
      console.log(`  = ${p.name} (${existing.id})`);
    } else {
      const r = await api('POST', `/guilds/${G}/roles`, {
        name: p.name, color: p.color, hoist: false, mentionable: false, permissions: '0',
      });
      if (!r.ok) { console.log(`  ! ${p.name}: ${r.error}`); continue; }
      ids[p.key] = r.body.id;
      created++;
      console.log(`  + ${p.name} (${r.body.id})`);
    }
    await sleep(300);
  }

  let state = { guild: G, categories: {}, channels: {}, roles: {}, forums: {} };
  try { state = JSON.parse(fs.readFileSync('server-state.json', 'utf8')); } catch { /* noop */ }
  state.roles = { ...(state.roles || {}), ping: { ...(state.roles?.ping || {}), ...ids } };
  fs.writeFileSync('server-state.json', JSON.stringify(state, null, 2));

  console.log(`\nPRONTO: ${created} criado(s), ${kept} já existia(m).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
