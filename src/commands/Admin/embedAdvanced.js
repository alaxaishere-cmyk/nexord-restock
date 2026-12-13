'use strict';

/**
 * /embed-advanced — opens the interactive multi-step embed builder panel
 * (fields, buttons, @everyone toggles, preview). Quick sends use /embed.
 */

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { respond } = require('../../utils/box');
const builderPanel = require('../../panels/builderPanel');

module.exports = {
  category: 'Admin',
  aliases: ['embed-advanced', 'embedbuilder', 'builder'],

  data: new SlashCommandBuilder()
    .setName('embed-advanced')
    .setDescription('Open the full embed builder (fields, buttons, preview)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    return builderPanel.open(interaction, 'embed');
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { content: 'You need Administrator permission to use `!embed-advanced`.' });
    }
    return respond(message, {
      content: 'Use the slash command **`/embed-advanced`** to open the interactive builder panel.',
    });
  },
};
