'use strict';

/**
 * /ticket — support tickets.
 *   open [reason] → private ticket channel with a Close button
 *   panel         → posts the PUBLIC container panel (🎫 Open Ticket)
 * When a Verified role is configured, tickets are verify-gated: users must
 * press Verify first (panel button, verify shortcut or /ticket open).
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');
const { respond, boxify, box, loadingPayload } = require('../../utils/box');

const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, quote } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const ticketManager = require('../../utils/ticketManager');
const db = require('../../utils/database');
const logger = require('../../utils/logger');

module.exports = {
  category: 'Utility',
  aliases: ['ticket', 't'],

  data: new SlashCommandBuilder()
    .setName('ticket')
    .setDescription('Support tickets — open one or post the public panel')
    .addSubcommand((sub) =>
      sub
        .setName('open')
        .setDescription('Open a private support ticket')
        .addStringOption((o) => o.setName('reason').setDescription('What do you need help with?'))
    )
    .addSubcommand((sub) =>
      sub.setName('panel').setDescription('Post the public ticket panel in this channel')
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'panel') return postPanel(interaction);
    const reason = interaction.options.getString('reason') || 'No reason provided';
    await respond(interaction, loadingPayload('Opening your private ticket…'));
    return openTicket(interaction.user, interaction.guild, interaction.channel, reason, (p) =>
      respond(interaction, { ...p, flags: MessageFlags.Ephemeral })
    );
  },

  async messageExecute(message, args) {
    const sub = (args[0] || '').toLowerCase();
    if (sub === 'panel') {
      if (!message.member?.permissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(message, {
          embeds: [errorEmbed('Tickets', 'Missing Permission', 'You need **Manage Messages** to post the panel.')],
        });
      }
      await message.channel.send(ticketPanelPayload());
      return respond(message, { embeds: [successEmbed('Tickets', 'Panel Posted', 'Support panel is live below.')] });
    }
    const reason = args.join(' ') || 'No reason provided';
    return openTicket(message.author, message.guild, message.channel, reason, (p) => respond(message, p));
  },

  /** Button path — `ticket:open` (support panel + verify shortcut). */
  async openFromButton(interaction) {
    await respond(interaction, loadingPayload('Opening your private ticket…'));
    return openTicket(interaction.user, interaction.guild, interaction.channel, 'Support (panel)', (p) =>
      respond(interaction, { ...p, flags: MessageFlags.Ephemeral })
    );
  },
};

/** PUBLIC container panel — reference layout, seen by everyone. */
function ticketPanelPayload() {
  return box('Tickets')
    .heading(`${EMOJIS.ticket} Nexord - Support`)
    .rule()
    .quote('Need a hand? Open a **private ticket** — staff will be with you shortly.')
    .rule()
    .row(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('ticket:open')
          .setLabel('Open Ticket')
          .setStyle(ButtonStyle.Success)
          .setEmoji(EMOJIS.ticket)
      )
    )
    .payload();
}

async function postPanel(interaction) {
  if (!interaction.memberPermissions || !interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
    return respond(interaction, {
      embeds: [errorEmbed('Tickets', 'Missing Permission', 'You need **Manage Messages** to post the panel.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  await interaction.channel.send(ticketPanelPayload());
  logger.info(`Ticket panel posted by ${interaction.user.id} → #${interaction.channel.name}`);
  return respond(interaction, {
    embeds: [successEmbed('Tickets', 'Panel Posted', 'Support panel is live below — anyone can open a ticket.')],
    flags: MessageFlags.Ephemeral,
  });
}

const MAX_OPEN_TICKETS = 2;

/** IDs of the user's currently-open support ticket channels. */
function openTicketChannels(guild, userId) {
  if (!guild || !guild.channels || !guild.channels.cache) return [];
  return guild.channels.cache
    .filter(
      (c) =>
        c.name.startsWith('ticket-') &&
        c.permissionOverwrites &&
        c.permissionOverwrites.cache &&
        c.permissionOverwrites.cache.has(userId)
    )
    .map((c) => c.id);
}

async function openTicket(user, guild, sourceChannel, reason, reply) {
  // --- Verify gate (only when a Verified role is configured) ------------
  const cfg = db.config.load();
  if (cfg.verifiedRole && guild.members && typeof guild.members.fetch === 'function') {
    const member = await guild.members.fetch(user.id).catch(() => null);
    if (member && !member.roles.cache.has(cfg.verifiedRole)) {
      const where = cfg.verifyChannel
        ? `Head to <#${cfg.verifyChannel}> and press **Verify** first.`
        : 'Press **Verify** first to unlock the server.';
      return reply({
        embeds: [errorEmbed('Tickets', 'Verify First', `${EMOJIS.tick} ${where}`)],
      });
    }
  }

  // --- Max open tickets per user (2) ------------------------------------
  const open = openTicketChannels(guild, user.id);
  if (open.length >= MAX_OPEN_TICKETS) {
    const list = open.map((id) => `• <#${id}>`).join('\n');
    return reply({
      embeds: [
        errorEmbed(
          'Tickets',
          'Ticket Limit',
          `${EMOJIS.tick} You already have **${open.length} open tickets** (max **${MAX_OPEN_TICKETS}**).\n${list}\n${quote('Close one before opening another.')}`
        ),
      ],
    });
  }

  const username = ticketManager.sanitizeName(user.username);
  const serial = db.formatSerial(db.nextSerial());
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
    // v2 containers can't carry content — mention first, container second
    await channel.send({ content: `<@${user.id}>`, allowedMentions: { parse: ['users'] } });
    await channel.send(boxify({ embeds: [embed], components: [ticketManager.closeRow()] }));
  } catch (err) {
    logger.error('Failed to post ticket embed', err);
  }

  logger.info(`Support ticket ${serial} opened by ${user.id} → #${channel.name}`);

  return reply({
    embeds: [successEmbed('Tickets', 'Ticket Opened', `Your private ticket: <#${channel.id}>`)],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder().setLabel('Open Ticket').setURL(channel.url).setStyle(ButtonStyle.Link)
      ),
    ],
  });
}
