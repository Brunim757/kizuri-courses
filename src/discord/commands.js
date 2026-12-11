// ============================================================
//  Comandos: /curso (principal) e /buscar (atalho).
//  Acha um curso e leva direto ao post com os PDFs.
// ============================================================
import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { COLORS, GUILD_ID, areaByKey } from '../config.js';
import { search } from '../db.js';

const COMMANDS = ['curso', 'buscar'];
const ephemeral = { flags: MessageFlags.Ephemeral };
const postUrl = (c) => (c.thread ? `https://discord.com/channels/${GUILD_ID}/${c.thread}` : '');

function builder(name, description) {
  return new SlashCommandBuilder()
    .setName(name)
    .setDescription(description)
    .addStringOption((o) => o
      .setName('termo')
      .setDescription('Nome ou tema do curso (ex.: licitação, LGPD, liderança)')
      .setRequired(true)
      .setAutocomplete(true))
    .toJSON();
}

export function buildCommandData() {
  return [
    builder('curso', 'Abrir um curso do catálogo'),
    builder('buscar', 'Procurar um curso no catálogo'),
  ];
}

export async function handleAutocomplete(interaction) {
  if (!COMMANDS.includes(interaction.commandName)) return;
  const q = interaction.options.getFocused() || '';
  const hits = search(q, 20);
  await interaction.respond(
    hits.map((c) => ({ name: c.title.slice(0, 100), value: c.title.slice(0, 100) })),
  ).catch(() => {});
}

export async function handleCommand(interaction) {
  if (!COMMANDS.includes(interaction.commandName)) return;

  const termo = interaction.options.getString('termo') || '';
  const hits = search(termo, 25);

  const embed = new EmbedBuilder().setColor(COLORS.brand).setTitle(`🔎 ${termo.slice(0, 120)}`);

  if (!hits.length) {
    embed.setColor(COLORS.mute).setDescription('_Nenhum curso encontrado. Tente outra palavra._');
    return interaction.reply({ embeds: [embed], ...ephemeral });
  }

  embed.setDescription(hits.slice(0, 20).map((c) => {
    const area = areaByKey(c.area);
    const url = postUrl(c);
    const titulo = url ? `**[${c.title}](${url})**` : `**${c.title}**`;
    const bits = [area.emoji, area.label, c.duration].filter(Boolean).join(' · ');
    return `${titulo}\n> ${bits}`;
  }).join('\n').slice(0, 4000));

  embed.setFooter({ text: `${hits.length} resultado(s) · clique no nome para abrir o post com o PDF` });

  return interaction.reply({ embeds: [embed], ...ephemeral });
}