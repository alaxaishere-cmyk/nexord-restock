'use strict';

/**
 * .call / !call / /call — inside a ticket channel: DM the ticket creator
 * a premium container with an "Open Ticket" link button, so they come back
 * (and reset the idle auto-delete timer).
 */

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { respond, box } = require('../../utils/box');
const { errorEmbed, successEmbed, quote } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const db = require('../../utils/database');
const logger = require('../../utils/logger');

const COOLDOWN_MS = 30_000;
const cooldown = new Map();

/** Premium DM container with a link back to the ticket. */
function callPayload(guildId, channelId) {
  return box('Tickets')
    .heading(`${EMOJIS.ticket} Nexcord - Ticket Call`)
    .rule()
    .quote('Staff needs you in your ticket!')
    .rule()
    .row(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Open Ticket')
          .setURL(`https://discord.com/channels/${guildId}/${channelId}`)
          .setStyle(ButtonStyle.Link)
          .setEmoji(EMOJIS.ticket)
      )
    )
    .payload();
}

async function runCall(source, { user, guild, channel, reply }) {
  const entry = guild && channel ? db.getTicket(channel.id) : null;
  const creatorId = entry && entry.creatorId;
  if (!creatorId) {
    return reply({
      embeds: [errorEmbed('Tickets', 'Not a Ticket', 'Use `.call` **inside a ticket channel**.')],
    });
  }

  const last = cooldown.get(channel.id) || 0;
  if (Date.now() - last < COOLDOWN_MS) {
    const wait = Math.ceil((COOLDOWN_MS - (Date.now() - last)) / 1000);
    return reply({ embeds: [errorEmbed('Tickets', 'Cooldown', `Wait **${wait}s** before calling again.`)] });
  }
  cooldown.set(channel.id, Date.now());

  let target;
  try {
    target = await source.client.users.fetch(creatorId);
  } catch {
    return reply({
      embeds: [errorEmbed('Tickets', 'Cannot DM', 'Could not find the ticket creator.')],
    });
  }

  try {
    await target.send(callPayload(guild.id, channel.id));
  } catch {
    return reply({
      embeds: [errorEmbed('Tickets', 'DMs Closed', "Couldn't DM the ticket creator — their DMs may be closed.")],
    });
  }

  logger.info(`.call → ${creatorId} for #${channel.name} by ${user.id}`);
  return reply({
    embeds: [
      successEmbed('Tickets', 'Called!', `${quote(`<@${creatorId}> has been DM'd a link to this ticket.`)}`),
    ],
  });
}

module.exports = {
  category: 'Utility',
  aliases: ['call'],

  data: new SlashCommandBuilder()
    .setName('call')
    .setDescription('DM the ticket creator a link to this ticket (use inside a ticket)'),

  async execute(interaction) {
    return runCall(interaction, {
      user: interaction.user,
      guild: interaction.guild,
      channel: interaction.channel,
      reply: (p) => respond(interaction, { ...p, flags: MessageFlags.Ephemeral }),
    });
  },

  async messageExecute(message) {
    return runCall(message, {
      user: message.author,
      guild: message.guild,
      channel: message.channel,
      reply: (p) => respond(message, p),
    });
  },
};
