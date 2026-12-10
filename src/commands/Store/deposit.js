'use strict';

/**
 * /deposit — opens the ephemeral Deposit Balance panel.
 */

const { SlashCommandBuilder } = require('discord.js');
const { respond } = require('../../utils/box');
const depositPanel = require('../../panels/depositPanel');

module.exports = {
  category: 'Store',
  aliases: ['deposit', 'dep'],

  data: new SlashCommandBuilder()
    .setName('deposit')
    .setDescription('Deposit balance via UPI or LTC (private ephemeral panel)'),

  async execute(interaction) {
    return depositPanel.send(interaction);
  },

  async messageExecute(message) {
    return respond(message, {
      content: 'Use **`/deposit`** (or the **Deposit Balance** button in the store) to top up.',
    });
  },
};
