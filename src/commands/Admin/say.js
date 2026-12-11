'use strict';

/**
 * /say — make the bot speak in a channel (announcements, pings).
 *   message  → what to say (supports @everyone / @role / @user pings)
 *   channel  → target (default: current)
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');
const { successEmbed, errorEmbed, quote } = require('../../utils/embeds');

module.exports = {
  category: 'Admin',
  aliases: ['say', 'speak'],

  data: new SlashCommandBuilder()
    .setName('say')
    .setDescription('Make the bot say something in a channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addStringOption((o) =>
      o.setName('message').setDescription('What should I say?').setMaxLength(2000).setRequired(true)
    )
    .addChannelOption((o) =>
      o
        .setName('channel')
        .setDescription('Where to say it (default: here)')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
    ),

  async execute(interaction) {
    const message = interaction.options.getString('message', true);
    const channel = interaction.options.getChannel('channel') || interaction.channel;

    if (!channel || typeof channel.send !== 'function') {
      return respond(interaction, {
        embeds: [errorEmbed('Say', 'Bad Channel', 'That channel cannot receive messages.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    try {
      await channel.send({
        content: message,
        allowedMentions: { parse: ['everyone', 'users', 'roles'] },
      });
    } catch (err) {
      return respond(interaction, {
        embeds: [errorEmbed('Say', 'Failed', `Could not send there (missing permissions?).\n${err.message}`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    return respond(interaction, {
      embeds: [successEmbed('Say', 'Delivered', `${quote(`Said it in <#${channel.id}>.`)}`)],
      flags: MessageFlags.Ephemeral,
    });
  },

  async messageExecute(message, args) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.ManageMessages)) {
      return respond(message, {
        embeds: [errorEmbed('Say', 'Missing Permission', 'You need **Manage Messages**.')],
      });
    }
    const text = args.join(' ');
    if (!text) {
      return respond(message, { embeds: [errorEmbed('Say', 'Nothing to Say', 'Usage: `!say <message>`')] });
    }
    await message.channel.send({ content: text, allowedMentions: { parse: ['everyone', 'users', 'roles'] } });
    return respond(message, { embeds: [successEmbed('Say', 'Delivered', 'Said it.')] });
  },
};
