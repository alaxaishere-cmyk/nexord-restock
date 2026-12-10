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
  PermissionFlagsBits, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');

const { baseEmbed, colors, DIVIDER, attachImage } = require('../../utils/embeds');
const { EMOJIS, emojiObj } = require('../../utils/emojis');
const { STORE_BANNER_IMAGE } = require('../../utils/constants');

const CATEGORY_EMOJI = {
  Admin: EMOJIS.tick,
  Store: EMOJIS.cart,
  Utility: EMOJIS.ticket,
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
          emoji: emojiObj('shine'),
        },
        {
          label: 'Admin',
          value: 'Admin',
          description: 'Store, products, restock, UPI, builders',
          emoji: emojiObj('tick'),
        },
        {
          label: 'Store',
          value: 'Store',
          description: 'Catalogue, deposits & wallet',
          emoji: emojiObj('cart'),
        },
        {
          label: 'Utility',
          value: 'Utility',
          description: 'Tickets, ping & help',
          emoji: emojiObj('ticket'),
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
        `▸ \`/verify\` — verification wall (Admin)\n` +
        `▸ \`/ticket open\` — open a support ticket\n` +
        `▸ \`/ticket panel\` — post the public support panel\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.gems} **${total}** commands registered  •  use the menu below to explore`
    );

  const files = [];
  const img = attachImage(embed, STORE_BANNER_IMAGE);
  if (img) files.push(img);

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

  return { embeds: [embed], components: [menuRow()], files, flags: MessageFlags.Ephemeral };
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
  const img = attachImage(embed, STORE_BANNER_IMAGE);
  if (img) files.push(img);

  return { embeds: [embed], components: [menuRow()], files, flags: MessageFlags.Ephemeral };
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
    return respond(interaction, overviewPayload(interaction.client));
  },

  /** Select-menu router for `help:page`. */
  async handleSelect(interaction) {
    const page = interaction.values?.[0] || 'overview';
    return respond(interaction, payloadFor(interaction.client, page));
  },

  async messageExecute(message) {
    const payload = overviewPayload(message.client);
    delete payload.flags; // messages can't be ephemeral
    return respond(message, payload);
  },
};
