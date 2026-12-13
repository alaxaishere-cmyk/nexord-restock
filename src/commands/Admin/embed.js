'use strict';

/**
 * /embed — EASY one-shot embed sender.
 *   /embed title: ... description: ... [color] [channel] [image]
 * The full multi-step builder lives at /embed-advanced.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');
const { baseEmbed, colors, errorEmbed, successEmbed, quote } = require('../../utils/embeds');

const COLOR_MAP = {
  gold: colors.gold,
  red: colors.error,
  green: colors.success,
  blue: colors.blurple,
  white: colors.white,
  black: colors.dark,
};

function parseColor(raw) {
  if (!raw) return colors.gold;
  const s = String(raw).trim().toLowerCase();
  if (COLOR_MAP[s]) return COLOR_MAP[s];
  const hex = s.replace(/^#/, '');
  if (/^[0-9a-f]{6}$/.test(hex)) return parseInt(hex, 16);
  if (/^[0-9a-f]{3}$/.test(hex)) return parseInt(hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2], 16);
  return null;
}

module.exports = {
  category: 'Admin',
  aliases: ['embed'],

  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Send a clean embed in one shot')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((o) => o.setName('title').setDescription('Embed title').setRequired(true).setMaxLength(256))
    .addStringOption((o) =>
      o.setName('description').setDescription('Embed description (markdown works)').setRequired(true).setMaxLength(4096)
    )
    .addStringOption((o) => o.setName('color').setDescription('gold / red / green / blue or #hex').setMaxLength(20))
    .addChannelOption((o) => o.setName('channel').setDescription('Where to send (default: here)').addChannelTypes(ChannelType.GuildText))
    .addStringOption((o) => o.setName('image').setDescription('Image URL (optional)').setMaxLength(500)),

  async execute(interaction) {
    const title = interaction.options.getString('title', true);
    const description = interaction.options.getString('description', true);
    const colorRaw = interaction.options.getString('color');
    const image = interaction.options.getString('image');
    const target = interaction.options.getChannel('channel') || interaction.channel;

    const color = parseColor(colorRaw);
    if (color === null) {
      return respond(interaction, {
        embeds: [errorEmbed('Embed', 'Invalid Color', 'Use **gold / red / green / blue** or a hex like `#f1c40f`.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (image && !/^https?:\/\/\S+$/i.test(image)) {
      return respond(interaction, {
        embeds: [errorEmbed('Embed', 'Invalid Image URL', 'Image URL must start with http(s)://')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const perms = target.permissionsFor(interaction.guild.members.me);
    if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
      return respond(interaction, {
        embeds: [
          errorEmbed(
            'Embed',
            'Missing Permission',
            `I can't send in <#${target.id}> — I need **View, Send Messages & Embed Links** there.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const embed = baseEmbed('Embed').setColor(color).setTitle(title).setDescription(description).setTimestamp();
    if (image) embed.setImage(image);

    try {
      await target.send({ embeds: [embed] });
    } catch (err) {
      return respond(interaction, {
        embeds: [errorEmbed('Embed', 'Send Failed', err.message.slice(0, 300))],
        flags: MessageFlags.Ephemeral,
      });
    }

    return respond(interaction, {
      embeds: [
        successEmbed(
          'Embed',
          'Sent',
          `Your embed was posted in <#${target.id}>.\n${quote('Need fields, buttons or a live preview? Use /embed-advanced.')}`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { content: 'You need Administrator permission to use `!embed`.' });
    }
    return respond(message, {
      content:
        'Use **`/embed title: ... description: ...`** for a quick embed, or **`/embed-advanced`** for the full builder (fields, buttons, preview).',
    });
  },
};
