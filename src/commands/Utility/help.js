'use strict';

/**
 * /help — premium Command Center.
 *
 * An ephemeral panel with a category select-menu (Overview / Admin / Store /
 * Utility), custom-emoji headers, `━━━` dividers and `▸` command bullets.
 */

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
} = require('discord.js');

const { baseEmbed, colors, DIVIDER, attachThumbnail } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const { STORE_BANNER_IMAGE } = require('../../utils/constants');

const CATEGORY_EMOJI = {
  Admin: EMOJIS.tick,
  Store: EMOJIS.cart,
  Utility: EMOJIS.ticket,
};

const OPTION_EMOJI = {
  overview: { name: 'shine', id: '1579826737187913830' },
  Admin: { name: 'tick', id: '1579826778145296404' },
  Store: { name: 'cart', id: '1579826733895524383' },
  Utility: { name: 'ticket', id: '1579826774953435197' },
};

function byCategory(client) {
  const map = new Map();
  for (const cmd of client.commands.values()) {
    const cat = cmd.category || 'Other';
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat).push(cmd);
  }
  // Stable order: Admin, Store, Utility, then the rest
  const order = ['Admin', 'Store', 'Utility'];
  return [...map.entries()].sort(
    (a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)
  );
}

function menuRow() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('help:page')
      .setPlaceholder('Browse the command centre')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions([
        {
          label: 'Overview',
          value: 'overview',
          description: 'Quick start & category index',
          emoji: OPTION_EMOJI.overview,
        },
        {
          label: 'Admin',
          value: 'Admin',
          description: 'Store, products, restock, UPI, builders',
          emoji: OPTION_EMOJI.Admin,
        },
        {
          label: 'Store',
          value: 'Store',
          description: 'Catalogue, deposits & wallet',
          emoji: OPTION_EMOJI.Store,
        },
        {
          label: 'Utility',
          value: 'Utility',
          description: 'Tickets, ping & help',
          emoji: OPTION_EMOJI.Utility,
        },
      ])
  );
}

/* ------------------------------------------------------------- pages */

function overviewPayload(client) {
  const categories = byCategory(client);
  const total = client.commands.size;

  const embed = baseEmbed('Help')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.cart} NEXORD DIGITAL ── Command Center`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.shine} Premium digital store with **instant** delivery.\n` +
        `${EMOJIS.tick} Prefix \`!\`  •  Every panel is **ephemeral** — only you see it.\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.legend} **QUICK START**\n` +
        `▸ \`/store\` — post the store banner\n` +
        `▸ \`/catalog\` — browse & buy products\n` +
        `▸ \`/deposit\` — top up via UPI / LTC\n` +
        `▸ \`/ticket\` — open a support ticket\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.gems} **${total}** commands registered  •  use the menu below to explore`
    );

  const files = [];
  const thumb = attachThumbnail(embed, STORE_BANNER_IMAGE);
  if (thumb) files.push(thumb);

  for (const [cat, cmds] of categories) {
    embed.addFields({
      name: `${CATEGORY_EMOJI[cat] || EMOJIS.standard} ${cat.toUpperCase()} — ${cmds.length}`,
      value: cmds.map((c) => `\`/${c.data.name}\``).join('   ') || '—',
      inline: false,
    });
  }

  embed.addFields({
    name: `${EMOJIS.caution} STAFF ONLY`,
    value: 'Admin commands require **Administrator** permission.',
    inline: false,
  });

  return { embeds: [embed], components: [menuRow()], files, ephemeral: true };
}

function categoryPayload(client, category) {
  const cmds = [...client.commands.values()].filter((c) => (c.category || 'Other') === category);
  const emoji = CATEGORY_EMOJI[category] || EMOJIS.standard;

  const lines = cmds.map(
    (c) => `▸ ${EMOJIS.check} \`/${c.data.name}\` — ${c.data.description}`
  );

  const embed = baseEmbed('Help')
    .setColor(colors.gold)
    .setTitle(`${emoji} ${category.toUpperCase()} COMMANDS`)
    .setDescription(
      `${DIVIDER}\n${lines.join('\n')}\n${DIVIDER}\n` +
        `${EMOJIS.tick} Prefix versions work too: \`!${cmds[0]?.data.name || 'help'}\`, \`!help\``
    );

  const files = [];
  const thumb = attachThumbnail(embed, STORE_BANNER_IMAGE);
  if (thumb) files.push(thumb);

  return { embeds: [embed], components: [menuRow()], files, ephemeral: true };
}

function payloadFor(client, page) {
  return page === 'overview' || !CATEGORY_EMOJI[page]
    ? overviewPayload(client)
    : categoryPayload(client, page);
}

/* ---------------------------------------------------------- interactions */

module.exports = {
  category: 'Utility',
  aliases: ['help', 'h', 'commands'],

  data: new SlashCommandBuilder()
    .setName('help')
    .setDescription('Open the premium command centre'),

  async execute(interaction) {
    return interaction.reply(overviewPayload(interaction.client));
  },

  /** Select-menu router for `help:page`. */
  async handleSelect(interaction) {
    const page = interaction.values?.[0] || 'overview';
    return interaction.editReply(payloadFor(interaction.client, page));
  },

  async messageExecute(message) {
    const payload = overviewPayload(message.client);
    delete payload.ephemeral;
    return message.reply(payload);
  },
};
