'use strict';

/**
 * /embed — opens the interactive ephemeral embed builder panel.
 */

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const builderPanel = require('../../panels/builderPanel');

module.exports = {
  category: 'Admin',
  aliases: ['embed'],

  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Open the interactive embed builder (ephemeral panel)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    return builderPanel.open(interaction, 'embed');
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return message.reply({ content: 'You need Administrator permission to use `!embed`.' });
    }
    // Prefix fallback: point users at the slash builder (modals need an interaction).
    return message.reply({
      content: 'Use the slash command **`/embed`** to open the interactive builder panel.',
    });
  },
};
