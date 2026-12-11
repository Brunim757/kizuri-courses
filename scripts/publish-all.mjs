// Publica os cursos que ainda não têm post, e sai.
//   node scripts/publish-all.mjs                    # publica tudo que falta
//   node scripts/publish-all.mjs 5                  # publica só 5 (teste)
//   node scripts/publish-all.mjs --minutes=240      # para sozinho em 240 min
//
// Rode com o bot PARADO (evita publicar duas vezes). Retomável:
// pode rodar de novo a qualquer momento — pula o que já foi.
import { Client, GatewayIntentBits, Events } from 'discord.js';
import { TOKEN } from '../src/config.js';
import { flush } from '../src/db.js';
import { refreshCatalog, syncPublishedFromDiscord, publishPending } from '../src/discord/publish.js';
import { log, err } from '../src/logger.js';

const args = process.argv.slice(2);
const limit = Number(args.find((a) => /^\d+$/.test(a))) || Infinity;
const minutes = Number((args.find((a) => a.startsWith('--minutes=')) || '').split('=')[1]) || 0;
const match = (args.find((a) => a.startsWith('--match=')) || '').slice('--match='.length);
const source = (args.find((a) => a.startsWith('--fonte=')) || '').slice('--fonte='.length);
const deadline = minutes ? Date.now() + minutes * 60_000 : Infinity;

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

client.once(Events.ClientReady, async () => {
  let code = 0;
  try {
    await refreshCatalog();
    await syncPublishedFromDiscord(client);
    const r = await publishPending(client, { limit, deadline, match, source });
    log(`fim: ${r.published} publicados · ${r.remaining} restantes${r.timeUp ? ' · tempo esgotado' : ''}`);
  } catch (e) {
    err(e.message);
    code = 1;
  }
  flush();
  client.destroy();
  process.exit(code);
});

client.login(TOKEN);