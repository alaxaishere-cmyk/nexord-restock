'use strict';

/**
 * /embed — opens the simple button builder panel
 * (Title · Description · Color / Image · Thumbnail · JSON / Save · Exit).
 */

const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { respond } = require('../../utils/box');
const builderPanel = require('../../panels/builderPanel');

module.exports = {
  category: 'Admin',
  aliases: ['embed'],

  data: new SlashCommandBuilder()
    .setName('embed')
    .setDescription('Open the embed builder panel (Title, Description, Color, Image…)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    return builderPanel.open(interaction, 'embed');
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { content: 'You need Administrator permission to use `!embed`.' });
    }
    return respond(message, { content: 'Use the slash command **`/embed`** to open the builder panel.' });
  },
};
