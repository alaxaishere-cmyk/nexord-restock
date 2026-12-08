'use strict';

/** /help — lists every command grouped by category. */

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { baseEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');

const CATEGORY_EMOJI = {
  Admin: EMOJIS.admin,
  Store: EMOJIS.crypto,
  Utility: EMOJIS.chat,
};

module.exports = {
  category: 'Utility',
  aliases: ['help', 'h', 'commands'],

  data: new SlashCommandBuilder().setName('help').setDescription('List all available commands'),

  async execute(interaction) {
    const isAdmin = Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
    return interaction.reply({ embeds: [buildHelp(interaction.client, isAdmin)], ephemeral: true });
  },

  async messageExecute(message) {
    const isAdmin = Boolean(message.member?.permissions?.has(PermissionFlagsBits.Administrator));
    return message.reply({ embeds: [buildHelp(message.client, isAdmin)] });
  },
};

function buildHelp(client, isAdmin) {
  const embed = baseEmbed('Help')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.chat} Nexord Digital — Commands`)
    .setDescription(
      `Prefix commands use \`!\` (e.g. \`!help\`).\nEverything interactive is **ephemeral** — only you see it.${DIVIDER}`
    );

  const byCategory = new Map();
  for (const cmd of client.commands.values()) {
    const cat = cmd.category || 'Other';
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(cmd);
  }

  for (const [cat, cmds] of byCategory) {
    // Admin commands are only listed for staff.
    const visible =
      cat === 'Admin' && !isAdmin ? cmds.filter((c) => !c.data.default_member_permissions) : cmds;
    const list = visible
      .map((c) => `\`/${c.data.name}\` — ${c.data.description}`)
      .join('\n');
    embed.addFields({ name: `${CATEGORY_EMOJI[cat] || '•'} ${cat}`, value: list.slice(0, 1024) || '—' });
  }

  embed.addFields({
    name: `${EMOJIS.ticket} Quick Start`,
    value: '`/store` post the store • `/catalog` browse • `/deposit` top up • `/ticket` get help',
  });

  return embed;
}
