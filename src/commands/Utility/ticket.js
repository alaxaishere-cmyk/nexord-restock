'use strict';

/**
 * /ticket — manually open a private support ticket with a Close button.
 */

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { respond, boxify } = require('../../utils/box');

const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const ticketManager = require('../../utils/ticketManager');
const logger = require('../../utils/logger');

module.exports = {
  category: 'Utility',
  aliases: ['ticket', 't'],

  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Open a private support ticket')
    .addStringOption((o) => o.setName('reason').setDescription('What do you need help with?')),

  async execute(interaction) {
    const reason = interaction.options.getString('reason') || 'No reason provided';
    return openTicket(interaction.user, interaction.guild, interaction.channel, reason, (p) =>
      respond(interaction, { ...p, flags: MessageFlags.Ephemeral })
    );
  },

  async messageExecute(message, args) {
    const reason = args.join(' ') || 'No reason provided';
    return openTicket(message.author, message.guild, message.channel, reason, (p) => respond(message, p));
  },
};

async function openTicket(user, guild, sourceChannel, reason, reply) {
  const username = ticketManager.sanitizeName(user.username);
  const serial = require('../../utils/database').formatSerial(require('../../utils/database').nextSerial());
  const channelName = `ticket-${serial}-${username}`.slice(0, 100);

  let channel;
  try {
    channel = await ticketManager.createTicketChannel(guild, {
      name: channelName,
      userId: user.id,
      type: 'support',
      meta: { serial, reason, userId: user.id },
    });
  } catch (err) {
    logger.error('Support ticket creation failed', err);
    return reply({
      embeds: [errorEmbed('Tickets', 'Failed', 'Could not create a ticket. Please contact staff.')],
    });
  }

  const embed = baseEmbed('Tickets')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.ticket} SUPPORT TICKET · ${serial}`)
    .setDescription(
      `${DIVIDER}\n${EMOJIS.tick} Hey <@${user.id}> — a staff member will be with you shortly.\n${EMOJIS.standard} **Reason:** ${reason}\n${DIVIDER}\n${EMOJIS.shine} Hit **Close Ticket** when you're done — an HTML transcript lands in your DMs.`
    );

  try {
    await channel.send(boxify({
      content: `<@${user.id}>`,
      embeds: [embed],
      components: [ticketManager.closeRow()],
      allowedMentions: { parse: ['users'] },
    }));
  } catch (err) {
    logger.error('Failed to post ticket embed', err);
  }

  logger.info(`Support ticket ${serial} opened by ${user.id} → #${channel.name}`);

  return reply({
    embeds: [successEmbed('Tickets', 'Ticket Opened', `Your private ticket: <#${channel.id}>`)],
    components: [
      new (require('discord.js').ActionRowBuilder)().addComponents(
        new (require('discord.js').ButtonBuilder)().setLabel('Open Ticket').setURL(channel.url).setStyle(require('discord.js').ButtonStyle.Link)
      ),
    ],
  });
}
