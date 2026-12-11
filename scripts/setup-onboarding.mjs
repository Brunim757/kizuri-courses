// ============================================================
//  Liga o onboarding do servidor com a escolha dos cargos de ping.
//
//  O onboarding é um recurso de servidor Community. Se o servidor
//  ainda não for Community, este script ativa (exige nível de
//  verificação Médio e filtro de conteúdo para todos os membros).
//
//  Rode:  node scripts/setup-onboarding.mjs
// ============================================================
import fs from 'node:fs';
import { TOKEN, GUILD_ID } from '../src/config.js';

const G = GUILD_ID;
const H = { Authorization: 'Bot ' + TOKEN, 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PROMPT_TITLE = 'Quais avisos você quer receber?';
const PINGS = [
  { key: 'cursos', emoji: '🔔', title: 'Novos cursos', description: 'Aviso quando um curso novo for publicado.' },
  { key: 'avisos', emoji: '📢', title: 'Avisos do servidor', description: 'Novidades, manutenção e recados.' },
  { key: 'parcerias', emoji: '🤝', title: 'Parcerias', description: 'Oportunidades e contatos de parceria.' },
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
    if (!res.ok) return { ok: false, status: res.status, error: json?.message || text, errors: json?.errors };
    return { ok: true, body: json };
  }
  return { ok: false, status: 429, error: 'rate limit' };
}

// Snowflake válido para IDs novos de prompt/opção.
let seq = 0n;
const newId = () => (((BigInt(Date.now()) - 1420070400000n) << 22n) | (seq++)).toString();

function loadState() {
  return JSON.parse(fs.readFileSync('server-state.json', 'utf8'));
}

async function ensureCommunity(state) {
  const g = await api('GET', `/guilds/${G}`);
  if (!g.ok) throw new Error(`servidor: ${g.error}`);
  if (g.body.features?.includes('COMMUNITY')) return;
  if (!state.channels?.guia) throw new Error('canal #guia não está no server-state');

  const r = await api('PATCH', `/guilds/${G}`, {
    verification_level: Math.max(2, g.body.verification_level ?? 0),
    explicit_content_filter: 2,
    features: [...(g.body.features || []), 'COMMUNITY'],
    rules_channel_id: state.channels.guia,
  });
  if (!r.ok) throw new Error(`ativar Community: ${r.error}`);
  console.log('  + servidor Community ativado (verificação média, filtro de conteúdo)');
}

async function main() {
  const who = await api('GET', '/users/@me');
  console.log(`# Bot: ${who.body?.username} · servidor ${G}`);

  const state = loadState();
  const ping = state.roles?.ping || {};
  for (const p of PINGS) {
    if (!ping[p.key]) throw new Error(`cargo de ping "${p.key}" não existe — rode scripts/add-ping-roles.mjs`);
  }

  await ensureCommunity(state);

  const current = await api('GET', `/guilds/${G}/onboarding`);
  if (!current.ok) throw new Error(`onboarding: ${current.error}`);
  const oldPrompt = current.body.prompts?.find((p) => p.title === PROMPT_TITLE) || current.body.prompts?.[0];

  const options = PINGS.map((p) => {
    // Reaproveita o ID se o cargo já estava configurado (não perde respostas).
    const old = oldPrompt?.options?.find((o) => (o.role_ids || []).includes(ping[p.key]));
    return {
      id: old?.id || newId(),
      role_ids: [ping[p.key]],
      emoji_name: p.emoji,
      title: p.title,
      description: p.description,
    };
  });

  const body = {
    prompts: [{
      id: oldPrompt?.id || newId(),
      type: 0,
      title: PROMPT_TITLE,
      single_select: false,
      required: false,
      in_onboarding: true,
      options,
    }],
    default_channel_ids: [
      state.channels?.guia,
      state.channels?.buscar,
      state.channels?.papo,
      state.channels?.pedidos,
    ].filter(Boolean),
    enabled: true,
    mode: 0,
  };

  const r = await api('PUT', `/guilds/${G}/onboarding`, body);
  if (!r.ok) {
    console.log(`  ! onboarding: ${r.error}`);
    if (r.errors) console.log(JSON.stringify(r.errors, null, 2));
    process.exitCode = 1;
    return;
  }

  console.log('  ✔ onboarding ligado — membros escolhem os cargos de ping');
  for (const o of r.body.prompts?.[0]?.options || []) {
    console.log(`    • ${o.emoji?.name || ''} ${o.title} → ${(o.role_ids || []).join(', ')}`);
  }
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
