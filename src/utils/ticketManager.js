'use strict';

/**
 * Ticket system: private channel creation, Close button, HTML transcripts,
 * and admin "credit balance" flow for deposit tickets.
 */

const {
  ChannelType,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle, MessageFlags } = require('discord.js');
const { respond } = require('./box');

const db = require('./database');
const { buildTranscript } = require('./transcripts');
const { baseEmbed, errorEmbed, colors, DIVIDER } = require('./embeds');
const { EMOJIS } = require('./emojis');
const logger = require('./logger');

/* -------------------------------------------------------------- helpers */

function isStaff(interaction) {
  try {
    if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
    const cfg = db.config.load();
    if (cfg.staffRole && interaction.member?.roles?.cache?.has(cfg.staffRole)) return true;
  } catch (err) {
    logger.error('isStaff check failed', err);
  }
  return false;
}

function sanitizeName(value) {
  return (
    String(value || 'user')
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9\-_]/g, '')
      .slice(0, 40) || 'user'
  );
}

/** Finds (or creates) the category that holds all private tickets. */
async function ensureTicketCategory(guild) {
  const cfg = db.config.load();
  if (cfg.ticketCategory) {
    const existing = guild.channels.cache.get(cfg.ticketCategory);
    if (existing && existing.type === ChannelType.GuildCategory) return existing;
  }
  const created = await guild.channels.create({
    name: '🎫 Nexord Tickets',
    type: ChannelType.GuildCategory,
  });
  db.config.update((c) => {
    c.ticketCategory = created.id;
    return c;
  });
  logger.info(`Created ticket category #${created.name}`);
  return created;
}

function permissionOverwrites(guild, userId) {
  const cfg = db.config.load();
  const staffAllow = [
    PermissionFlagsBits.ViewChannel,
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.ReadMessageHistory,
    PermissionFlagsBits.AttachFiles,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ManageMessages,
  ];
  const overwrites = [
    { id: guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: userId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks,
      ],
    },
  ];
  if (cfg.staffRole) overwrites.push({ id: cfg.staffRole, allow: staffAllow });
  return overwrites;
}

/**
 * Creates a private ticket channel and registers it in the database.
 * @returns {Promise<import('discord.js').GuildTextBasedChannel>}
 */
async function createTicketChannel(guild, { name, userId, type, meta = {} }) {
  const category = await ensureTicketCategory(guild);
  const channel = await guild.channels.create({
    name: name.slice(0, 100),
    type: ChannelType.GuildText,
    parent: category.id,
    permissionOverwrites: permissionOverwrites(guild, userId),
    reason: `Nexord ticket (${type}) for ${userId}`,
  });
  db.addTicket(channel.id, { creatorId: userId, type, meta });
  return channel;
}

function closeRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close')
      .setLabel('Close Ticket')
      .setStyle(ButtonStyle.Danger)
      .setEmoji(EMOJIS.ticket)
  );
}

function creditRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('deposit:credit')
      .setLabel('Credit Balance (Admin)')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.tick)
  );
}

/* ------------------------------------------------------- close flow */

/* ------------------------------------- auto-delete (timer + idle) */

/** channelId → last message time (ticket channels only). */
const activity = new Map();

/** Called from messageCreate for any message inside a ticket channel. */
function touchTicket(channel) {
  if (channel && channel.name && channel.name.startsWith('ticket-')) {
    activity.set(channel.id, Date.now());
  }
}

/** Snowflake → epoch ms (fallback when activity map is cold). */
function snowflakeTs(id) {
  try {
    return Number((BigInt(id) >> 22n) + 1420070400000n);
  } catch {
    return 0;
  }
}

function lastActivity(channel, fallback) {
  return (
    activity.get(channel.id) ||
    (channel.lastMessageId ? snowflakeTs(channel.lastMessageId) : 0) ||
    fallback ||
    channel.createdAt ||
    Date.now()
  );
}

/**
 * Close a ticket without an interaction: transcript → DM creator → delete.
 * Used by the auto-delete sweeper (timer / idle).
 */
async function closeTicketChannel(channel, reason) {
  const entry = db.getTicket(channel.id);
  const creatorId = entry?.creatorId;

  let transcript;
  try {
    transcript = await buildTranscript(channel);
  } catch (err) {
    logger.warn(`Transcript failed for #${channel.name}: ${err.message}`);
  }

  if (transcript && creatorId) {
    try {
      const user = await channel.client.users.fetch(creatorId);
      await user.send({
        content: `${EMOJIS.ticket} Transcript for **#${channel.name}** — ${reason}`,
        files: [transcript],
      });
    } catch (err) {
      logger.warn(`Could not DM transcript to ${creatorId}: ${err.message}`);
    }
  }

  db.removeTicket(channel.id);
  activity.delete(channel.id);
  await channel.delete(`Nexord ${reason}`);
  logger.info(`Auto-deleted #${channel.name} (${reason})`);
}

/**
 * Sweep every ticket channel: hard lifetime (meta.autoDelete) or guild-wide
 * idle timeout (cfg.ticketIdle — no messages for that long).
 */
async function sweepTickets(client) {
  const cfg = db.config.load();
  const idleMs = Number(cfg.ticketIdle) || 0;

  for (const guild of client.guilds.cache.values()) {
    for (const ch of guild.channels.cache.values()) {
      if (!ch || !ch.name || !ch.name.startsWith('ticket-') || typeof ch.delete !== 'function') continue;
      try {
        const entry = db.getTicket(ch.id);
        const created = (entry && entry.createdAt) || ch.createdAt || Date.now();
        const autoMs = Number(entry && entry.meta && entry.meta.autoDelete) || 0;

        let reason = null;
        if (autoMs && Date.now() - created >= autoMs) reason = 'auto-delete timer';
        else if (idleMs && Date.now() - lastActivity(ch, created) >= idleMs) reason = 'auto-delete idle';

        if (reason) await closeTicketChannel(ch, reason);
      } catch (err) {
        logger.error(`Ticket sweep failed for #${ch.name}: ${err.message}`);
      }
    }
  }
}

async function closeFlow(interaction) {
  const entry = db.getTicket(interaction.channelId);
  const creatorId = entry?.creatorId;

  const allowed =
    interaction.user.id === creatorId || isStaff(interaction) || !creatorId;
  if (!allowed) {
    return respond(interaction, {
      embeds: [errorEmbed('Tickets', 'Not Allowed', 'Only the ticket creator or staff can close this ticket.')],
      flags: MessageFlags.Ephemeral,
    });
  }

  await respond(interaction, {
    embeds: [
      baseEmbed('Tickets')
        .setColor(colors.gold)
        .setTitle(`${EMOJIS.ticket} CLOSING TICKET…`)
        .setDescription(
          `${DIVIDER}\n${EMOJIS.shine} Generating the HTML transcript…\n${EMOJIS.tick} It will be DM'd to the ticket creator.`
        ),
    ],
    flags: MessageFlags.Ephemeral,
  });

  const channel = interaction.channel;

  // 1) Generate transcript
  let transcript;
  try {
    transcript = await buildTranscript(channel);
  } catch (err) {
    logger.error('Transcript generation failed', err);
    try {
      await interaction.followUp({ content: '⚠️ Transcript failed — closing anyway in 5s.', flags: MessageFlags.Ephemeral });
    } catch { /* ignore */ }
  }

  // 2) DM the transcript to the ticket creator
  if (transcript && creatorId) {
    try {
      const user = await interaction.client.users.fetch(creatorId);
      await user.send({
        content: `${EMOJIS.ticket} Transcript for **#${channel.name}**`,
        files: [transcript],
      });
    } catch (err) {
      logger.warn(`Could not DM transcript to ${creatorId}: ${err.message}`);
      try {
        await interaction.followUp({
          content: `⚠️ I couldn't DM you the transcript (are DMs closed?). It will be dropped here in 5s.`,
          flags: MessageFlags.Ephemeral,
        });
        await channel.send({ files: [transcript] });
      } catch { /* ignore */ }
    }
  }

  // 3) Delete the channel 5 seconds later
  db.removeTicket(interaction.channelId);
  try {
    await interaction.followUp({
      content: `✅ Transcript ready. This channel will be **deleted in 5 seconds**.`,
      flags: MessageFlags.Ephemeral,
    });
  } catch { /* ignore */ }

  setTimeout(async () => {
    try {
      await channel.delete('Nexord ticket closed');
    } catch (err) {
      logger.error(`Failed to delete ticket channel ${channel.id}`, err);
    }
  }, 5000);
}

/* -------------------------------------------- deposit credit (admin) */

async function askCreditAmount(interaction) {
  const modal = new ModalBuilder()
    .setCustomId('deposit:credit')
    .setTitle('Credit Deposit to Wallet')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('amount')
          .setLabel('Amount to credit (₹)')
          .setPlaceholder('e.g. 500')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
      )
    );
  await interaction.showModal(modal);
}

async function handleCreditModal(interaction) {
  if (!isStaff(interaction)) {
    return respond(interaction, {
      embeds: [errorEmbed('Deposit', 'Staff Only', 'Only admins can credit balances.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  const amount = Number.parseFloat(interaction.fields.getTextInputValue('amount'));
  if (!Number.isFinite(amount) || amount <= 0) {
    return respond(interaction, {
      embeds: [errorEmbed('Deposit', 'Invalid Amount', 'Enter a positive number.')],
      flags: MessageFlags.Ephemeral,
    });
  }

  const entry = db.getTicket(interaction.channelId);
  const targetId = entry?.meta?.userId || entry?.creatorId || interaction.user.id;
  const newBalance = db.credit(targetId, amount);

  // Reflect it on the ticket message
  try {
    const embed = baseEmbed('Deposit')
      .setColor(colors.success)
      .setTitle(`${EMOJIS.gift} Deposit Credited`)
      .addFields(
        { name: 'User', value: `<@${targetId}>`, inline: true },
        { name: 'Credited', value: `₹${amount}`, inline: true },
        { name: 'New Balance', value: `₹${newBalance}`, inline: true },
      );
    await interaction.message.edit({ embeds: [embed], components: [] });
  } catch (err) {
    logger.warn(`Could not edit deposit message: ${err.message}`);
  }

  return respond(interaction, {
    embeds: [
      baseEmbed('Deposit')
        .setColor(colors.success)
        .setTitle('✅ Balance Credited')
        .setDescription(`<@${targetId}> now has a balance of **₹${newBalance}**.`),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

/* --------------------------------------------------- interaction router */

async function handleButton(interaction) {
  const action = interaction.customId.split(':')[1];
  if (action === 'open') return require('../commands/Utility/ticket').openFromButton(interaction);
  if (action === 'close') return closeFlow(interaction);
  if (action === 'credit') return askCreditAmount(interaction);
  throw new Error(`Unknown ticket action: ${action}`);
}

async function handleModal(interaction) {
  if (interaction.customId === 'deposit:credit') return handleCreditModal(interaction);
  throw new Error(`Unknown ticket modal: ${interaction.customId}`);
}

module.exports = {
  isStaff,
  sanitizeName,
  ensureTicketCategory,
  createTicketChannel,
  closeRow,
  creditRow,
  handleButton,
  handleModal,
  touchTicket,
  sweepTickets,
  closeTicketChannel,
};
