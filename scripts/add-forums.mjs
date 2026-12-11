// ============================================================
//  Cria SÓ as áreas que faltam no servidor (não apaga nada).
//  Usado para acrescentar as áreas novas do GINEAD sem rodar o
//  setup completo (que limpa o servidor).
//
//  Rode:  node scripts/add-forums.mjs
// ============================================================
import fs from 'node:fs';
import { AREAS, TOKEN, GUILD_ID } from '../src/config.js';

const G = GUILD_ID;
const H = { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' };
const T = { CATEGORY: 4, FORUM: 15 };
const P = {
  ADD_REACTIONS: 1n << 6n, VIEW: 1n << 10n, SEND: 1n << 11n, MANAGE_MESSAGES: 1n << 13n,
  EMBED: 1n << 14n, ATTACH: 1n << 15n, READ: 1n << 16n, EXT_EMOJI: 1n << 18n,
  MANAGE_THREADS: 1n << 34n, CREATE_PUBLIC_THREADS: 1n << 35n, SEND_IN_THREADS: 1n << 38n,
};
const bits = (...a) => a.reduce((x, y) => x | y, 0n).toString();
const OW_FORUM = { id: G, type: 0, allow: bits(P.VIEW, P.READ, P.ADD_REACTIONS), deny: bits(P.SEND, P.CREATE_PUBLIC_THREADS, P.SEND_IN_THREADS, P.MANAGE_THREADS) };
const staffOverwrite = (id) => ({
  id, type: 0,
  allow: bits(P.VIEW, P.READ, P.SEND_IN_THREADS, P.EMBED, P.ATTACH, P.MANAGE_THREADS),
  deny: bits(P.SEND, P.CREATE_PUBLIC_THREADS),
});
const TAGS = ['Gratuito', 'Certificado', 'GINEAD'].map((name) => ({ name }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function readState() {
  try { return JSON.parse(fs.readFileSync('server-state.json', 'utf8')); }
  catch { return { guild: G, categories: {}, channels: {}, roles: {}, forums: {} }; }
}
function saveState(state) {
  fs.writeFileSync('server-state.json', JSON.stringify(state, null, 2));
}

const GUIDE_TEXT = [
  'Uma biblioteca de **cursos gratuitos** da Escola Virtual de Governo (ENAP) e do **GINEAD**, organizada por área.',
  '',
  '**Para estudar:** abra a área que quiser no **🎓 Catálogo de Cursos** (ENAP) ou no **📚 Cursos Livres** (GINEAD). Dentro do post está a **apostila em PDF** para baixar.',
  '',
  '**Para achar:** use `/curso` com o nome ou o tema do curso — ele te leva direto ao post.',
  '',
  '**Regras:** respeito acima de tudo. O Catálogo é a biblioteca; conversa é no **#・papo** e sugestões no **#・pedidos**. Sem pirataria, spam ou autopromoção.',
].join('\n');

async function ensureCategory(state) {
  const chs = (await api('GET', `/guilds/${G}/channels`)).body || [];
  const found = chs.find((c) => c.type === T.CATEGORY && c.name.includes('Cursos Livres'));
  if (found) {
    state.categories = { ...(state.categories || {}), livres: found.id };
    return found.id;
  }
  const r = await api('POST', `/guilds/${G}/channels`, { name: '📚 Cursos Livres', type: T.CATEGORY, position: 2 });
  if (!r.ok) throw new Error(`categoria: ${r.error}`);
  state.categories = { ...(state.categories || {}), livres: r.body.id };
  console.log('  + categoria 📚 Cursos Livres');
  return r.body.id;
}

async function ensureGuide(state) {
  const guia = state.channels?.guia;
  if (!guia) return;
  const who = await api('GET', '/users/@me');
  const botId = who.body?.id;
  const msgs = (await api('GET', `/channels/${guia}/messages?limit=50`)).body || [];
  const msg = msgs.find((m) => m.author?.id === botId && m.embeds?.[0]?.title?.includes('Como usar o Kizuri Courses'));
  if (!msg) return console.log('  ! mensagem do guia não encontrada (pulando)');
  const old = msg.embeds[0];
  const r = await api('PATCH', `/channels/${guia}/messages/${msg.id}`, {
    embeds: [{ title: old.title, color: old.color, description: GUIDE_TEXT, footer: old.footer }],
  });
  console.log(r.ok ? '  ✔ guia atualizado' : `  ! guia: ${r.error}`);
}

async function main() {
  const who = await api('GET', '/users/@me');
  console.log(`# Bot: ${who.body?.username} · servidor ${G}`);
  const state = readState();
  state.forums = state.forums || {};
  state.categories = state.categories || {};

  const staffId = state.roles?.staff;
  if (!staffId) console.log('  ! cargo Staff não está no server-state; os fóruns ficam sem o overwrite dele');

  const catId = await ensureCategory(state);
  const areas = AREAS.filter((a) => a.group === 'livres');
  let created = 0, kept = 0;

  for (let i = 0; i < areas.length; i++) {
    const a = areas[i];
    const existing = state.forums[a.key];
    if (existing) {
      const ch = await api('GET', `/channels/${existing}`);
      if (ch.ok) {
        kept++;
        if (staffId) {
          const ow = staffOverwrite(staffId);
          await api('PUT', `/channels/${existing}/permissions/${staffId}`, { type: 0, allow: ow.allow, deny: ow.deny });
        }
        continue;
      }
    }
    const overwrites = staffId ? [OW_FORUM, staffOverwrite(staffId)] : [OW_FORUM];
    const r = await api('POST', `/guilds/${G}/channels`, {
      name: `${a.emoji}・${a.slug}`,
      type: T.FORUM,
      parent_id: catId,
      permission_overwrites: overwrites,
      topic: `${a.label} — cada curso é um post com a apostila em PDF.`,
      available_tags: TAGS,
      default_reaction_emoji: { emoji_name: '⭐' },
      position: i,
    });
    if (!r.ok) { console.log(`  ! ${a.label}: ${r.error}`); continue; }
    state.forums[a.key] = r.body.id;
    created++;
    console.log(`  + ${a.emoji}・${a.slug} (${r.body.id})`);
    await sleep(350);
  }

  saveState(state);
  await ensureGuide(state);
  console.log(`\nPRONTO: ${created} fórum(s) criado(s), ${kept} já existia(m).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
