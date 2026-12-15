// ============================================================
//  Kizuri Courses — (re)constrói o servidor do zero.
//
//  APAGA todos os canais e cargos atuais e recria:
//    📖 Servidor     #guia (como usar + regras)
//    🎓 Catálogo     26 fóruns por área (só o bot publica)
//    💬 Comunidade   #buscar · #papo · #pedidos
//
//  Rode:  node scripts/setup.mjs
//  (usa só a API do Discord; não precisa ligar o bot)
// ============================================================
import fs from 'node:fs';
import { AREAS, TOKEN, GUILD_ID } from '../src/config.js';

const G = GUILD_ID;
const H = { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' };

const T = { TEXT: 0, CATEGORY: 4, FORUM: 15 };
const P = {
  ADD_REACTIONS: 1n << 6n, VIEW: 1n << 10n, SEND: 1n << 11n, MANAGE_MESSAGES: 1n << 13n,
  EMBED: 1n << 14n, ATTACH: 1n << 15n, READ: 1n << 16n, EXT_EMOJI: 1n << 18n,
  MANAGE_THREADS: 1n << 34n, CREATE_PUBLIC_THREADS: 1n << 35n, SEND_IN_THREADS: 1n << 38n,
};
const bits = (...a) => a.reduce((x, y) => x | y, 0n).toString();

// Leitura: vê e lê, mas não escreve.
const OW_READ = { id: G, type: 0, allow: bits(P.VIEW, P.READ, P.ADD_REACTIONS), deny: bits(P.SEND, P.CREATE_PUBLIC_THREADS, P.SEND_IN_THREADS) };
// Fóruns: só o bot publica.
const OW_FORUM = { id: G, type: 0, allow: bits(P.VIEW, P.READ, P.ADD_REACTIONS), deny: bits(P.SEND, P.CREATE_PUBLIC_THREADS, P.SEND_IN_THREADS, P.MANAGE_THREADS) };
// Chat: tudo liberado.
const OW_CHAT = { id: G, type: 0, allow: bits(P.VIEW, P.SEND, P.READ, P.ADD_REACTIONS, P.EMBED, P.ATTACH, P.EXT_EMOJI, P.CREATE_PUBLIC_THREADS), deny: '0' };

// Cargo de staff: ajuda sem poder de admin. Vê, responde dentro dos posts,
// apaga mensagens e organiza tópicos — mas NÃO cria posts no Catálogo.
const STAFF_NAME = '🛠️ Staff';
const STAFF_PERMS = bits(P.VIEW, P.SEND, P.READ, P.ADD_REACTIONS, P.EMBED, P.ATTACH, P.EXT_EMOJI,
  P.MANAGE_MESSAGES, P.MANAGE_THREADS, P.SEND_IN_THREADS, P.CREATE_PUBLIC_THREADS);
const staffOverwrite = (id) => ({
  id, type: 0,
  allow: bits(P.VIEW, P.READ, P.ADD_REACTIONS, P.SEND_IN_THREADS, P.EMBED, P.ATTACH, P.MANAGE_THREADS),
  deny: bits(P.SEND, P.CREATE_PUBLIC_THREADS),
});

// Cargos de notificação: sem permissões, só para mencionar quem quer ser avisado.
const PINGS = [
  { key: 'cursos', name: '🔔 Ping Cursos', color: 0x6c5ce7 },
  { key: 'avisos', name: '📢 Ping Avisos', color: 0xfee75c },
  { key: 'parcerias', name: '🤝 Ping Parcerias', color: 0xeb459e },
];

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

const TAGS = ['Gratuito', 'Certificado', 'ENAP'].map((name) => ({ name }));
const TAGS_LIVRES = ['Gratuito', 'Certificado', 'GINEAD'].map((name) => ({ name }));
const BRAND = 0x6c5ce7;
const ACCENT = 0x00d1b2;

async function cleanup() {
  const r = await api('GET', `/guilds/${G}/channels`);
  for (const c of (r.ok ? r.body : [])) {
    const d = await api('DELETE', `/channels/${c.id}`);
    console.log(d.ok ? `  - canal removido: ${c.name}` : `  ! canal ${c.name}: ${d.error}`);
    await sleep(220);
  }
  const rr = await api('GET', `/guilds/${G}/roles`);
  for (const role of (rr.ok ? rr.body : [])) {
    if (role.name === '@everyone' || role.managed) continue;
    const d = await api('DELETE', `/guilds/${G}/roles/${role.id}`);
    console.log(d.ok ? `  - cargo removido: ${role.name}` : `  ! cargo ${role.name}: ${d.error}`);
    await sleep(220);
  }
}

async function ensureStaff() {
  const roles = (await api('GET', `/guilds/${G}/roles`)).body || [];
  let role = roles.find((r) => r.name === STAFF_NAME);
  if (!role) {
    const r = await api('POST', `/guilds/${G}/roles`, {
      name: STAFF_NAME, color: ACCENT, hoist: true, mentionable: false, permissions: STAFF_PERMS,
    });
    role = r.body;
    console.log(r.ok ? `  + cargo ${STAFF_NAME}` : `  ! cargo staff: ${r.error}`);
  } else {
    // garante as permissões certas se o cargo já existia
    await api('PATCH', `/guilds/${G}/roles/${role.id}`, { permissions: STAFF_PERMS });
  }
  return role;
}

async function ensurePings() {
  const roles = (await api('GET', `/guilds/${G}/roles`)).body || [];
  const ids = {};
  for (const p of PINGS) {
    let role = roles.find((r) => r.name === p.name);
    if (!role) {
      const r = await api('POST', `/guilds/${G}/roles`, {
        name: p.name, color: p.color, hoist: false, mentionable: false, permissions: '0',
      });
      role = r.body;
      console.log(r.ok ? `  + cargo ${p.name}` : `  ! cargo ${p.name}: ${r.error}`);
    } else {
      await api('PATCH', `/guilds/${G}/roles/${role.id}`, {
        color: p.color, hoist: false, mentionable: false, permissions: '0',
      });
    }
    if (role?.id) ids[p.key] = role.id;
    await sleep(220);
  }
  return ids;
}

/** Dá ao staff acesso de resposta dentro dos posts, sem poder criar posts. */
async function applyStaffToForums(staffId, forumIds) {
  for (const id of forumIds) {
    if (!id) continue;
    const ow = staffOverwrite(staffId);
    const r = await api('PUT', `/channels/${id}/permissions/${staffId}`, { type: 0, allow: ow.allow, deny: ow.deny });
    console.log(r.ok ? `  + staff no fórum ${id}` : `  ! staff ${id}: ${r.error}`);
    await sleep(220);
  }
}

async function mkCat(name, position) {
  const r = await api('POST', `/guilds/${G}/channels`, { name, type: T.CATEGORY, position });
  console.log(r.ok ? `  + ${name}` : `  ! ${name}: ${r.error}`);
  return r.body;
}
async function mkCh(name, parent_id, type, overwrite, extra = {}) {
  const r = await api('POST', `/guilds/${G}/channels`, {
    name, type, parent_id,
    permission_overwrites: overwrite ? (Array.isArray(overwrite) ? overwrite : [overwrite]) : undefined,
    ...extra,
  });
  console.log(r.ok ? `  + ${name}` : `  ! ${name}: ${r.error}`);
  return r.body;
}
async function send(id, payload) {
  if (!id) return;
  const r = await api('POST', `/channels/${id}/messages`, payload);
  if (!r.ok) console.log(`  ! msg em ${id}: ${r.error}`);
  return r.body;
}

async function main() {
  const who = await api('GET', '/users/@me');
  console.log(`# Bot: ${who.body?.username} · servidor ${G}`);

  // Modo rápido: só garante o cargo de staff (não apaga nada).
  if (process.argv.includes('--staff')) {
    const staff = await ensureStaff();
    if (!staff?.id) return console.log('\nNão consegui criar o cargo.');
    let forumIds = [];
    try { forumIds = Object.values(JSON.parse(fs.readFileSync('server-state.json', 'utf8')).forums || {}); } catch { /* noop */ }
    if (!forumIds.length) {
      const chs = (await api('GET', `/guilds/${G}/channels`)).body || [];
      forumIds = chs.filter((c) => c.type === T.FORUM).map((c) => c.id);
    }
    await applyStaffToForums(staff.id, forumIds);

    // guarda o id do cargo no estado, sem mexer no resto
    try {
      const state = JSON.parse(fs.readFileSync('server-state.json', 'utf8'));
      state.roles = { ...(state.roles || {}), staff: staff.id };
      fs.writeFileSync('server-state.json', JSON.stringify(state, null, 2));
    } catch { /* sem state: nada a atualizar */ }

    console.log(`\nPRONTO. Cargo ${STAFF_NAME} (${staff.id}) pronto em ${forumIds.length} fóruns.`);
    return;
  }

  console.log('# Limpando canais e cargos');
  await cleanup();

  console.log('# Cargo de staff');
  const staff = await ensureStaff();
  console.log('# Cargos de ping');
  const pings = await ensurePings();

  console.log('# Identidade');
  const g = await api('PATCH', `/guilds/${G}`, { name: 'Kizuri Courses' });
  console.log(g.ok ? '  servidor = Kizuri Courses' : `  ! ${g.error}`);

  console.log('# Categorias');
  const cInfo = await mkCat('📖 Servidor', 0);
  const cCatalog = await mkCat('🎓 Catálogo de Cursos', 1);
  const cCommunity = await mkCat('💬 Comunidade', 2);
  await sleep(300);

  console.log('# Servidor');
  const guia = await mkCh('📖・guia', cInfo.id, T.TEXT, OW_READ, { topic: 'Como usar o Kizuri Courses' });
  await sleep(300);

  console.log('# Catálogo (fóruns por área)');
  const forums = {};
  for (let i = 0; i < AREAS.length; i++) {
    const a = AREAS[i];
    const tags = a.group === 'livres' ? TAGS_LIVRES : TAGS;
    const ch = await mkCh(`${a.emoji}・${a.slug}`, cCatalog.id, T.FORUM, staff?.id ? [OW_FORUM, staffOverwrite(staff.id)] : OW_FORUM, {
      topic: `${a.label} — cada curso é um post com a apostila em PDF.`,
      available_tags: tags,
      default_reaction_emoji: { emoji_name: '⭐' },
      position: i,
    });
    forums[a.key] = ch?.id;
    await sleep(320);
  }

  console.log('# Comunidade');
  const buscar = await mkCh('🔎・buscar', cCommunity.id, T.TEXT, OW_CHAT, { topic: 'Use o comando /curso para abrir um curso' });
  const papo = await mkCh('💬・papo', cCommunity.id, T.TEXT, OW_CHAT, { topic: 'Papo livre' });
  const pedidos = await mkCh('💡・pedidos', cCommunity.id, T.TEXT, OW_CHAT, { topic: 'Sugira um curso para o catálogo' });
  await sleep(400);

  console.log('# Mensagens');
  await send(guia?.id, { embeds: [{
    title: '📖 Como usar o Kizuri Courses',
    color: BRAND,
    description: [
      'Uma biblioteca de **cursos gratuitos** da Escola Virtual de Governo (ENAP), do **GINEAD** e do **Portal IDEA**, organizada por área.',
      '',
      '**Para estudar:** abra a área que quiser no **🎓 Catálogo de Cursos**. Dentro do post está a **apostila em PDF** para baixar.',
      '',
      '**Para achar:** use `/curso` com o nome ou o tema do curso — ele te leva direto ao post.',
      '',
      '**Avisos:** escolha no onboarding (ou em **Canais e cargos**) quais pings quer receber.',
      '',
      '**Regras:** respeito acima de tudo. O Catálogo é a biblioteca; conversa é no **#・papo** e sugestões no **#・pedidos**. Sem pirataria, spam ou autopromoção.',
    ].join('\n'),
    footer: { text: 'Kizuri Courses' },
  }] });

  await send(buscar?.id, { embeds: [{
    title: '🔎 Abrir um curso',
    color: ACCENT,
    description: 'Escreva **`/curso`** e digite o nome ou o tema (ex.: `licitação`, `LGPD`, `liderança`). Eu mostro os cursos e o link direto do post. `/buscar` faz a mesma coisa.',
    footer: { text: 'Kizuri Courses • busca' },
  }] });

  await send(papo?.id, { embeds: [{
    color: ACCENT,
    description: '💬 **Bem-vindos ao papo.** O que você tá estudando?',
    footer: { text: 'Kizuri Courses' },
  }] });

  await send(pedidos?.id, { embeds: [{
    title: '💡 Pedidos de curso',
    color: ACCENT,
    description: 'Não achou o que queria? Escreve aqui o curso ou o tema — a curadoria dá um jeito de adicionar.',
    footer: { text: 'Kizuri Courses • pedidos' },
  }] });

  console.log('# Cargo');
  const roles = (await api('GET', `/guilds/${G}/roles`)).body || [];
  const mine = roles.find((r) => r.name.toLowerCase().includes('kizuri'));
  if (mine) await api('PATCH', `/guilds/${G}/roles/${mine.id}`, { name: 'Kizuri Courses', color: BRAND, hoist: true, mentionable: false });
  else await api('POST', `/guilds/${G}/roles`, { name: 'Kizuri Courses', color: BRAND, hoist: true, mentionable: false });

  fs.writeFileSync('server-state.json', JSON.stringify({
    guild: G,
    categories: { info: cInfo?.id, catalog: cCatalog?.id, community: cCommunity?.id },
    channels: { guia: guia?.id, buscar: buscar?.id, papo: papo?.id, pedidos: pedidos?.id },
    roles: { staff: staff?.id, ping: pings },
    forums,
  }, null, 2));

  console.log('\nPRONTO.');
}

main().catch((e) => console.error(e));
