'use strict';

/**
 * /catalog — Store Directory.
 *   view → private ephemeral panel (same as the BUY PRODUCTS flow)
 *   setup → posts the PUBLIC container panel everyone sees; every click
 *           resolves ephemerally for the clicker only
 */

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const storePanel = require('../../panels/storePanel');
const { respond } = require('../../utils/box');
const { baseEmbed, errorEmbed } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');

module.exports = {
  category: 'Store',
  aliases: ['catalog', 'cat', 'shop'],

  data: new SlashCommandBuilder()
    .setName('catalog')
    .setDescription('Browse the store directory')
    .addSubcommand((sub) => sub.setName('view').setDescription('Open your private store directory panel'))
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Post the public catalog panel in this channel (everyone sees it)')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'setup') {
      if (!interaction.memberPermissions || !interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
        return respond(interaction, {
          embeds: [errorEmbed('Catalog', 'Missing Permission', 'You need **Manage Messages** to post the public panel.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      return storePanel.postPublic(interaction);
    }
    return storePanel.open(interaction);
  },

  async messageExecute(message) {
    return respond(message, {
      embeds: [
        baseEmbed('Store').setDescription(
          `${EMOJIS.cart} Use **\`/catalog view\`** for your private panel or **\`/catalog setup\`** to post the public catalog.`
        ),
      ],
    });
  },
};
