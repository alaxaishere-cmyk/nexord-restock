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
  ChannelType,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
} = require('discord.js');
const { respond, boxify, box, loadingPayload } = require('../../utils/box');

const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, quote } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const ticketManager = require('../../utils/ticketManager');
const db = require('../../utils/database');
const logger = require('../../utils/logger');

/** Shared timer choices (slash dropdowns). */
const TIMER_CHOICES = [
  { name: 'Off', value: 'off' },
  { name: '10 minutes', value: '10m' },
  { name: '30 minutes', value: '30m' },
  { name: '1 hour', value: '1h' },
  { name: '3 hours', value: '3h' },
  { name: '6 hours', value: '6h' },
  { name: '12 hours', value: '12h' },
  { name: '24 hours', value: '24h' },
];
const TIMER_MS = {
  off: 0,
  '10m': 6e5,
  '30m': 18e5,
  '1h': 36e5,
  '3h': 108e5,
  '6h': 216e5,
  '12h': 432e5,
  '24h': 864e5,
};

/** Shared button/select entry point for opening a private ticket. */
async function openFromInteraction(interaction, reason) {
  await respond(interaction, loadingPayload('Opening your private ticket…'));
  return openTicket(interaction.user, interaction.guild, interaction.channel, reason, (p) =>
    respond(interaction, { ...p, flags: MessageFlags.Ephemeral })
  );
}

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
        .addStringOption((o) =>
          o
            .setName('auto-delete')
            .setDescription('Auto-delete this ticket after a while')
            .setChoices(TIMER_CHOICES)
        )
    )
    .addSubcommand((sub) =>
      sub.setName('panel').setDescription('Post the public ticket panel in this channel')
    )
    .addSubcommand((sub) =>
      sub
        .setName('idle')
        .setDescription('Auto-delete tickets with no activity for a while (Admin)')
        .addStringOption((o) =>
          o.setName('timer').setDescription('Idle timeout before auto-delete').setChoices(TIMER_CHOICES).setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('logs')
        .setDescription('Set the ticket logs channel (transcripts + reopen)')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Logs channel (default: here)').addChannelTypes(ChannelType.GuildText)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'panel') return postPanel(interaction);
    if (sub === 'idle') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(interaction, {
          embeds: [errorEmbed('Tickets', 'Missing Permission', 'You need **Manage Messages** to change auto-delete.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      const timer = interaction.options.getString('timer', true);
      const ms = TIMER_MS[timer] ?? 0;
      db.config.update((cfg) => {
        cfg.ticketIdle = ms;
        return cfg;
      });
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Tickets',
            'Idle Auto-Delete Set',
            ms
              ? `${EMOJIS.tick} Tickets with **no messages for ${timer}** will be auto-deleted (transcript DM'd first).`
              : `${EMOJIS.tick} Idle auto-delete is now **off**.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (sub === 'logs') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(interaction, {
          embeds: [errorEmbed('Tickets', 'Missing Permission', 'You need **Manage Messages** to set the logs channel.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      const logChannel = interaction.options.getChannel('channel') || interaction.channel;
      db.config.update((cfg) => {
        cfg.ticketLogChannel = logChannel.id;
        return cfg;
      });
      let testOk = true;
      try {
        await logChannel.send(
          boxify({
            embeds: [successEmbed('Tickets', 'Logs Configured', 'Transcripts, close info & the 🔓 Reopen button will arrive here.')],
          })
        );
      } catch {
        testOk = false;
      }
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Tickets',
            'Logs Channel Set',
            testOk
              ? `Ticket logs will post in <#${logChannel.id}> — ✅ test message posted above.`
              : `Saved <#${logChannel.id}>, but I **couldn't post there** — give the bot **View, Send Messages, Embed Links & Attach Files** in that channel.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
    const reason = interaction.options.getString('reason') || 'No reason provided';
    const autoMs = TIMER_MS[interaction.options.getString('auto-delete') || 'off'] ?? 0;
    await respond(interaction, loadingPayload('Opening your private ticket…'));
    return openTicket(interaction.user, interaction.guild, interaction.channel, reason, (p) =>
      respond(interaction, { ...p, flags: MessageFlags.Ephemeral }),
      autoMs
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
    if (sub === 'logs') {
      if (!message.member?.permissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(message, {
          embeds: [errorEmbed('Tickets', 'Missing Permission', 'You need **Manage Messages** to set the logs channel.')],
        });
      }
      db.config.update((cfg) => {
        cfg.ticketLogChannel = message.channel.id;
        return cfg;
      });
      let testOk = true;
      try {
        await message.channel.send(
          boxify({
            embeds: [successEmbed('Tickets', 'Logs Configured', 'Transcripts, close info & the 🔓 Reopen button will arrive here.')],
          })
        );
      } catch {
        testOk = false;
      }
      return respond(message, {
        embeds: [
          successEmbed(
            'Tickets',
            'Logs Channel Set',
            testOk
              ? `Ticket logs will post in <#${message.channel.id}> — ✅ test message posted above.`
              : `Saved, but I **couldn't post here** — check my **View/Send/Embed/Attach** permissions.`
          ),
        ],
      });
    }
    const reason = args.join(' ') || 'No reason provided';
    return openTicket(message.author, message.guild, message.channel, reason, (p) => respond(message, p));
  },

  /** Button path — support, partnership and staff-application tickets. */
  async openFromButton(interaction, reason = 'Support (panel)') {
    return openFromInteraction(interaction, reason);
  },

  /** Product dropdown path — `ticket:product`. */
  async handleSelect(interaction) {
    if (interaction.customId !== 'ticket:product') {
      return respond(interaction, {
        embeds: [errorEmbed('Tickets', 'Unknown Menu', 'This ticket menu is not handled.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const value = interaction.values?.[0];
    if (!value) {
      return respond(interaction, {
        embeds: [errorEmbed('Tickets', 'Nothing Selected', 'Pick a product first.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (value === 'general') return openFromInteraction(interaction, 'General Support');
    if (!value.startsWith('product:')) {
      return respond(interaction, {
        embeds: [errorEmbed('Tickets', 'Invalid Product', 'That product option is no longer available.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const productId = value.slice('product:'.length);
    const product = (db.products.load().products || []).find((p) => String(p.id) === productId);
    if (!product) {
      return respond(interaction, {
        embeds: [errorEmbed('Tickets', 'Product Not Found', 'That product no longer exists. Ask an admin to refresh the panel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    return openFromInteraction(interaction, `Product: ${product.name} (${product.id})`);
  },

  /** Rules button — an ephemeral card using the reference panel's safety note. */
  async showRules(interaction) {
    return respond(interaction, ticketRulesPayload());
  },

  ticketPanelPayload,
};

/** PUBLIC container panel — NG Mart ticket-centre layout (image-54). */
const TICKET_BANNER = 'ngmart-ticket-banner.png';
const TICKET_ACCENT = 0x8b5cf6;

function productOptions() {
  const products = (db.products.load().products || []).filter((p) => p && p.id).slice(0, 25);
  if (!products.length) {
    return [
      {
        label: 'General Support',
        value: 'general',
        description: 'Open a private support ticket',
      },
    ];
  }
  return products.map((product) => ({
    label: String(product.name || product.id).slice(0, 100),
    value: `product:${product.id}`.slice(0, 100),
    description: String(product.category || 'Private purchase').slice(0, 100),
  }));
}

function productSelectRow() {
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId('ticket:product')
      .setPlaceholder('Select a product')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(productOptions())
  );
}

function ticketButton(customId, label, style, emoji) {
  return new ButtonBuilder()
    .setCustomId(customId)
    .setLabel(label)
    .setStyle(style)
    .setEmoji(emoji);
}

function ticketRulesPayload() {
  return box('Tickets')
    .accent(TICKET_ACCENT)
    .heading('📜 Ticket Rules')
    .rule()
    .text('Read the rules first. Never send passwords or OTPs.')
    .payload({ flags: MessageFlags.Ephemeral });
}

function ticketPanelPayload() {
  return box('Tickets')
    .accent(TICKET_ACCENT)
    .image(TICKET_BANNER)
    .softRule()
    .heading('💜 How can we help?')
    .text('Choose a product to start a private purchase ticket.')
    .row(productSelectRow())
    .rule()
    .section(
      '**General support**\nQuestions or order issues',
      ticketButton('ticket:open', 'Support', ButtonStyle.Primary, '⚡')
    )
    .rule()
    .section(
      '**Partnerships**\nWork with NG Mart',
      ticketButton('ticket:partner', 'Partner', ButtonStyle.Secondary, '💛')
    )
    .rule()
    .section(
      '**Staff applications**\nApply to join our team',
      ticketButton('ticket:apply', 'Apply', ButtonStyle.Secondary, '🛠️')
    )
    .rule()
    .text('Read the rules first. Never send passwords or OTPs.')
    .row(
      new ActionRowBuilder().addComponents(
        ticketButton('ticket:rules', 'Rules', ButtonStyle.Secondary, '📜')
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

async function openTicket(user, guild, sourceChannel, reason, reply, autoDeleteMs = 0) {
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
      meta: { serial, reason, userId: user.id, autoDelete: autoDeleteMs || undefined },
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

  if (autoDeleteMs) {
    try {
      const when = new Date(Date.now() + autoDeleteMs).toLocaleString('en-GB', { hour12: false });
      await channel.setTopic(`⏳ auto-delete: ${when}`);
    } catch (err) {
      logger.warn(`Could not set auto-delete topic: ${err.message}`);
    }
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
