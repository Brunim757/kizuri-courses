// ============================================================
//  Kizuri Courses — bot mínimo.
//  Ao ligar, ele NÃO publica nada: só sobe o /curso e o /buscar.
//  Publicar é ação explícita (scripts/publish-all.mjs ou
//  AUTO_PUBLISH=1 npm start).
// ============================================================
import { Client, GatewayIntentBits, Events, REST, Routes, MessageFlags } from 'discord.js';
import { TOKEN, CLIENT_ID, GUILD_ID } from './config.js';
import { log, err } from './logger.js';
import { flush } from './db.js';
import { buildCommandData, handleCommand, handleAutocomplete } from './discord/commands.js';
import { refreshCatalog, syncPublishedFromDiscord, publishPending } from './discord/publish.js';

if (!TOKEN) { err('DISCORD_TOKEN ausente no .env'); process.exit(1); }

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function registerCommands() {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  try {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: buildCommandData() });
    log('comandos /curso e /buscar registrados');
  } catch (e) { err('registro:', e.message); }
}

client.once(Events.ClientReady, async (c) => {
  log(`online: ${c.user.tag} · ${c.guilds.cache.size} servidor(es)`);
  await registerCommands();

  // Liga só o catálogo. Publicar é sempre uma escolha explícita.
  if (process.env.AUTO_PUBLISH !== '1') {
    log('bot ligado só para os comandos — nada será publicado automaticamente');
    return;
  }

  (async () => {
    try { await refreshCatalog(); } catch (e) { err('catálogo:', e.message); }
    try { await syncPublishedFromDiscord(client); } catch (e) { err('sync:', e.message); }
    log('AUTO_PUBLISH=1 — publicando os cursos que ainda não têm post...');
    try {
      const r = await publishPending(client, { watch: true });
      log(`publicação encerrada: ${r.published} agora · ${r.remaining} restantes`);
    } catch (e) { err('publicação:', e.message); }
  })();
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) return await handleAutocomplete(interaction);
    if (interaction.isChatInputCommand()) return await handleCommand(interaction);
  } catch (e) {
    err('interaction:', e.message);
    if (interaction.isRepliable?.() && !interaction.replied && !interaction.deferred) {
      interaction.reply({ content: '⚠️ Algo deu errado.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

client.on(Events.Error, (e) => err('client:', e.message));

function shutdown() {
  log('encerrando, salvando catálogo...');
  try { flush(); } catch { /* noop */ }
  client.destroy();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('exit', () => { try { flush(); } catch { /* noop */ } });
process.on('uncaughtException', (e) => err('uncaught:', e?.stack || e?.message || String(e)));
process.on('unhandledRejection', (e) => err('unhandled:', e?.stack || e?.message || String(e)));

client.login(TOKEN);
