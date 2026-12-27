'use strict';

/**
 * /restock — configure the automatic restock alert channel.
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
// (EMOJIS used in premium embed titles)

async function setChannel(interaction, channel) {
  const textBased = channel && (
    channel.type === ChannelType.GuildText ||
    (typeof channel.isTextBased === 'function' && channel.isTextBased())
  );
  if (!channel?.id || !textBased) {
    return respond(interaction, {
      embeds: [errorEmbed('Restock', 'Invalid Channel', 'Pick a text channel.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  db.config.update((cfg) => {
    cfg.restockChannel = channel.id;
    return cfg;
  });
  return respond(interaction, {
    embeds: [
      successEmbed(
        'Restock',
        'Restock Alerts Enabled',
        `New stock alerts will ping \`@here\` in <#${channel.id}>.${DIVIDER}Try it: \`/product stock\``
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

/**
 * Channel options can be unresolved when Discord does not include the
 * resolved channel in the interaction payload. Resolve the raw option value
 * from the guild instead of passing null into the channel validator.
 */
async function resolveChannel(interaction) {
  const direct = typeof interaction.options.getChannel === 'function'
    ? interaction.options.getChannel('channel')
    : null;
  if (direct) return direct;

  const option = typeof interaction.options.get === 'function'
    ? interaction.options.get('channel')
    : null;
  const channelId = option?.value;
  const channels = interaction.guild?.channels;
  if (!channelId || !channels) return null;

  const cached = typeof channels.cache?.get === 'function'
    ? channels.cache.get(channelId)
    : null;
  if (cached) return cached;
  if (typeof channels.fetch === 'function') {
    try {
      return await channels.fetch(channelId);
    } catch {
      return null;
    }
  }
  return null;
}

module.exports = {
  category: 'Admin',
  aliases: ['restock'],

  data: new SlashCommandBuilder()
    .setName('restock')
    .setDescription('Configure automatic restock alerts')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('set')
        .setDescription('Set the channel that receives @here restock pings')
        .addChannelOption((o) => o.setName('channel').setDescription('Alert channel').addChannelTypes(ChannelType.GuildText).setRequired(true))
    )
    .addSubcommand((sub) => sub.setName('show').setDescription('Show the current restock channel'))
    .addSubcommand((sub) => sub.setName('clear').setDescription('Disable restock alerts')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const cfg = db.config.load();

    if (sub === 'set') return setChannel(interaction, await resolveChannel(interaction));

    if (sub === 'show') {
      return respond(interaction, {
        embeds: [
          baseEmbed('Restock')
            .setTitle(`${EMOJIS.boost} RESTOCK ALERTS`)
            .setDescription(
              cfg.restockChannel
                ? `${DIVIDER}\n${EMOJIS.tick} Alert channel → <#${cfg.restockChannel}>\n${EMOJIS.gems} \`@here\` pings on every \`/product stock\``
                : `${DIVIDER}\n_${EMOJIS.caution} Not configured yet — \`/restock set #channel\`._`
            ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    // clear
    db.config.update((c) => {
      c.restockChannel = null;
      return c;
    });
    return respond(interaction, {
      embeds: [successEmbed('Restock', 'Disabled', 'Restock alerts have been turned off.')],
      flags: MessageFlags.Ephemeral,
    });
  },

  async messageExecute(message, args) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { embeds: [errorEmbed('Restock', 'Admin Only', 'You need Administrator permission.')] });
    }
    const sub = (args[0] || 'show').toLowerCase();
    const channel = message.mentions.channels.first();
    if (sub === 'set') {
      if (!channel) return respond(message, { embeds: [errorEmbed('Restock', 'Usage', '`!restock set #channel`')] });
      return setChannel({ ...wrap(message), reply: (p) => { const { flags, ephemeral, ...rest } = p || {}; return respond(message, rest); } }, channel);
    }
    if (sub === 'clear') {
      db.config.update((c) => {
        c.restockChannel = null;
        return c;
      });
      return respond(message, { embeds: [successEmbed('Restock', 'Disabled', 'Restock alerts turned off.')] });
    }
    const cfg = db.config.load();
    return respond(message, {
      embeds: [
        baseEmbed('Restock').setDescription(cfg.restockChannel ? `Alert channel: <#${cfg.restockChannel}>` : '_Not configured._'),
      ],
    });
  },
};

function wrap(message) {
  return {
    guild: message.guild,
    channel: message.channel,
    user: message.author,
    member: message.member,
    client: message.client,
    reply: (p) => { const { flags, ephemeral, ...rest } = p || {}; return respond(message, rest); },
  };
}
