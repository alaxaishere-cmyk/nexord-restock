'use strict';

/**
 * /announce — opens the interactive ephemeral announcement builder panel.
 * (@everyone is ON by default for announcements.)
 */

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { respond } = require('../../utils/box');
const builderPanel = require('../../panels/builderPanel');

module.exports = {
  category: 'Admin',
  aliases: ['announce', 'ann'],

  data: new SlashCommandBuilder()
    .setName('announce')
    .setDescription('Open the interactive announcement builder (ephemeral panel)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    return builderPanel.open(interaction, 'announce');
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { content: 'You need Administrator permission to use `!announce`.' });
    }
    return respond(message, {
      content: 'Use the slash command **`/announce`** to open the interactive builder panel.',
    });
  },
};
