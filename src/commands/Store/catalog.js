'use strict';

/**
 * /catalog — opens the ephemeral Store Directory (same panel as BUY PRODUCTS).
 */

const { SlashCommandBuilder } = require('discord.js');
const storePanel = require('../../panels/storePanel');

module.exports = {
  category: 'Store',
  aliases: ['catalog', 'cat', 'shop'],

  data: new SlashCommandBuilder()
    .setName('catalog')
    .setDescription('Browse the store directory (private ephemeral panel)'),

  async execute(interaction) {
    return storePanel.open(interaction);
  },

  async messageExecute(message) {
    // Prefix fallback: post a short pointer (panels need interactions).
    return message.reply({
      content: 'Use **`/catalog`** (or the **BUY PRODUCTS** button) to open the store directory.',
    });
  },
};
