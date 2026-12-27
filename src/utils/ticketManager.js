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
const { respond, box, boxify } = require('./box');

const db = require('./database');
const { buildTranscript } = require('./transcripts');
const fs = require('fs');
const path = require('path');
const { baseEmbed, errorEmbed, successEmbed, colors, DIVIDER, quote } = require('./embeds');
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
    name: '🎫 Nexcord Tickets',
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
    reason: `Nexcord ticket (${type}) for ${userId}`,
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
function fmtDur(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}h ${mm}m` : `${m}m`;
}

/** 🔓 Reopen button for ticket-log messages. */
function reopenRow(channelId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:reopen:${channelId}`)
      .setLabel('Reopen Ticket')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🔓')
  );
}

/** Premium log container: close info + transcript + reopen button. */
function ticketLogPayload({ entry, channelName, closedBy, closeReason, reopenId, transcript, closedAt }) {
  const created = entry && entry.createdAt;
  const end = closedAt || (entry && entry.closedAt) || Date.now();
  const timeLines = [
    created ? `📅 **Created:** <t:${Math.floor(created / 1000)}:F>` : null,
    `🔒 **Closed:** <t:${Math.floor(end / 1000)}:F>`,
    `⏱️ **Duration:** ${fmtDur(end - (created || end))}`,
  ]
    .filter(Boolean)
    .join('\n');
  const b = box('Tickets')
    .heading(`${EMOJIS.ticket} Nexcord - Ticket Log`)
    .rule()
    .text(
      `**Channel:** #${channelName}\n**Creator:** <@${(entry && entry.creatorId) || 'unknown'}>\n**Reason:** ${(entry && entry.meta && entry.meta.reason) || '—'}`
    )
    .rule()
    .text(`**Closed by:** ${closedBy}\n**Close reason:** ${closeReason}\n${timeLines}`);
  if (transcript) b.file(transcript);
  return b
    .text(`${EMOJIS.shine} **View:** download the \`.html\` file and open it in any browser.`)
    .row(reopenRow(reopenId))
    .payload();
}

/** Premium transcript DM: info box + clean file card (image-49 → v2). */
function transcriptDMPayload({ channelName, reason, entry, transcript, closedBy }) {
  const created = entry && entry.createdAt;
  const end = Date.now();
  const lines = [
    `**Channel:** #${channelName || 'unknown'}`,
    reason ? `**Reason:** ${reason}` : null,
    closedBy ? `**Closed by:** ${closedBy}` : null,
    created ? `📅 **Created:** <t:${Math.floor(created / 1000)}:F>` : null,
    `⏱️ **Duration:** ${fmtDur(end - (created || end))}`,
  ]
    .filter(Boolean)
    .join('\n');
  const b = box('Tickets')
    .heading(`${EMOJIS.ticket} Nexcord · Transcript`)
    .rule()
    .text(lines)
    .rule();
  if (transcript) b.file(transcript);
  return b
    .text(
      `${EMOJIS.shine} **How to view:** download the \`.html\` file and open it in any browser — the last **500** messages.`
    )
    .payload();
}

/** Post a ticket log to cfg.ticketLogChannel (no-op when unset). */
async function postTicketLog(guild, opts) {
  try {
    const cfg = db.config.load();
    if (!cfg.ticketLogChannel || !guild) return;
    const ch =
      guild.channels.cache.get(cfg.ticketLogChannel) ||
      (await guild.channels.fetch(cfg.ticketLogChannel).catch(() => null));
    if (!ch || typeof ch.send !== 'function') return;
    await ch.send(ticketLogPayload(opts));
  } catch (err) {
    logger.warn(`Ticket log post failed: ${err.message}`);
  }
}

function historyFile(channelId) {
  return path.join(__dirname, '..', 'data', `ticket-history-${channelId}.json`);
}

/** Snapshot the conversation BEFORE the channel is deleted (reopen replays it). */
async function captureHistory(channel) {
  try {
    let out = [];
    let before;
    for (let page = 0; page < 10; page++) {
      const batch = await channel.messages.fetch(before ? { limit: 100, before } : { limit: 100 });
      if (!batch || batch.size === 0) break;
      const arr = [...batch.values()]
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((m) => ({
          authorId: m.author.id,
          authorName: m.author.username || m.author.tag || 'Member',
          authorAvatar: typeof m.author.displayAvatarURL === 'function' ? m.author.displayAvatarURL() : null,
          content: m.content || '',
          timestamp: m.createdTimestamp,
          attachments: [...m.attachments.values()].map((a) => ({ url: a.url, name: a.name })),
          embeds: m.embeds.map((e) => (e && typeof e.toJSON === 'function' ? e.toJSON() : null)).filter(Boolean),
        }));
      out = arr.concat(out);
      if (batch.size < 100) break;
      const ids = [...batch.keys()].sort();
      before = ids[0];
    }
    fs.writeFileSync(historyFile(channel.id), JSON.stringify(out));
    logger.info(`Captured ${out.length} messages of #${channel.name} for reopen`);
  } catch (err) {
    logger.warn(`History capture failed for #${channel.name}: ${err.message}`);
  }
}

/** Re-post captured messages (oldest → newest) through a temp webhook. */
async function replayHistory(channel, file) {
  let history;
  try {
    history = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return 0;
  }
  if (!Array.isArray(history) || history.length === 0) return 0;

  let webhook;
  try {
    webhook = await channel.createWebhook({ name: 'Nexcord Ticket History' });
  } catch (err) {
    logger.warn(`Replay webhook failed: ${err.message}`);
    return 0;
  }

  let count = 0;
  try {
    for (const m of history) {
      const meta = {
        username: String(m.authorName || 'Member').slice(0, 80),
        avatarURL: m.authorAvatar || undefined,
        allowedMentions: { parse: [] },
      };
      const embeds = Array.isArray(m.embeds) ? m.embeds.slice(0, 10) : [];
      const content = m.content ? String(m.content).slice(0, 2000) : null;
      if (content || embeds.length) {
        try {
          await webhook.send({ ...meta, content: content || undefined, embeds: embeds.length ? embeds : undefined });
          count += 1;
        } catch (err) {
          logger.warn(`Replay message failed: ${err.message}`);
        }
      }
      const atts = Array.isArray(m.attachments)
        ? m.attachments.filter((a) => a && a.url).slice(0, 10)
        : [];
      if (atts.length) {
        try {
          await webhook.send({
            ...meta,
            files: atts.map((a) => ({ attachment: a.url, name: a.name || 'attachment' })),
          });
          count += 1;
        } catch (err) {
          logger.warn(`Replay attachment failed: ${err.message}`);
        }
      }
    }
  } finally {
    try {
      await webhook.delete();
    } catch { /* ignore */ }
  }
  logger.info(`Replayed ${count} messages into #${channel.name}`);
  return count;
}

async function closeTicketChannel(channel, reason) {
  const entry = db.getTicket(channel.id);
  const creatorId = entry?.creatorId;

  await captureHistory(channel);

  let transcript;
  try {
    transcript = await buildTranscript(channel);
  } catch (err) {
    logger.warn(`Transcript failed for #${channel.name}: ${err.message}`);
  }

  if (transcript && creatorId) {
    try {
      const user = await channel.client.users.fetch(creatorId);
      await user.send(
        transcriptDMPayload({
          channelName: channel.name,
          reason,
          entry,
          transcript,
          closedBy: 'Auto-delete',
        })
      );
    } catch (err) {
      logger.warn(`Could not DM transcript to ${creatorId}: ${err.message}`);
    }
  }

  await postTicketLog(channel.guild, {
    entry,
    channelName: channel.name,
    closedBy: 'Auto-delete',
    closeReason: reason,
    closedAt: Date.now(),
    reopenId: channel.id,
    transcript,
  });
  db.markTicketClosed(channel.id, reason, channel.name);
  activity.delete(channel.id);
  await channel.delete(`Nexcord ${reason}`);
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

  // Snapshot the conversation BEFORE close (reopen replays it)
  await captureHistory(channel);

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
      await user.send(
        transcriptDMPayload({
          channelName: channel.name,
          reason: (entry && entry.meta && entry.meta.reason) || 'Closed manually',
          entry,
          transcript,
          closedBy: `<@${interaction.user.id}>`,
        })
      );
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

  // 3) Log to the ticket-logs channel, then delete 5 seconds later
  await postTicketLog(interaction.guild, {
    entry,
    channelName: channel.name,
    closedBy: `<@${interaction.user.id}>`,
    closeReason: 'Closed manually',
    closedAt: Date.now(),
    reopenId: channel.id,
    transcript,
  });
  db.markTicketClosed(interaction.channelId, 'closed manually', channel.name);
  try {
    await interaction.followUp({
      content: `✅ Transcript ready. This channel is deleting now — reopen it from the logs anytime.`,
      flags: MessageFlags.Ephemeral,
    });
  } catch { /* ignore */ }
  try {
    await channel.delete('Nexcord ticket closed');
  } catch (err) {
    logger.error(`Failed to delete ticket channel ${channel.id}`, err);
  }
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

/** Shared 🔓 REOPENED welcome box (restore + fresh-create paths). */
async function sendReopenWelcome(channel, creatorId, serial, reason) {
  const embed = baseEmbed('Tickets')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.ticket} 🔓 REOPENED TICKET · ${serial}`)
    .setDescription(
      `${DIVIDER}\n${EMOJIS.tick} Hey <@${creatorId}> — this ticket was **reopened**.\n${EMOJIS.standard} **Reason:** ${reason}\n${DIVIDER}\n${EMOJIS.shine} Hit **Close Ticket** when you're done — the transcript lands in the logs **and** your DMs.`
    );
  try {
    await channel.send(
      boxify({
        content: `<@${creatorId}>`,
        embeds: [embed],
        components: [closeRow()],
        allowedMentions: { parse: ['users'] },
      })
    );
  } catch (err) {
    logger.warn(`Reopen welcome failed: ${err.message}`);
  }
}

/** 🔓 Reopen a closed (auto-deleted / manually closed) ticket from a log. */
async function reopenTicket(interaction, oldChannelId) {
  const entry = db.getTicket(oldChannelId);
  if (!entry || !entry.closedAt) {
    return respond(interaction, {
      embeds: [errorEmbed('Tickets', 'Cannot Reopen', 'This ticket can no longer be reopened.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  const guild = interaction.guild;
  if (!guild) {
    return respond(interaction, {
      embeds: [errorEmbed('Tickets', 'Server Only', 'Reopen only works from the server logs channel.')],
      flags: MessageFlags.Ephemeral,
    });
  }

  const creatorId = entry.creatorId;

  // Reopen is restricted: ticket creator OR admin/staff — nobody else.
  if (interaction.user.id !== creatorId && !isStaff(interaction)) {
    return respond(interaction, {
      embeds: [
        errorEmbed(
          'Tickets',
          'Not Allowed',
          'Only the ticket creator or an admin can reopen this ticket.'
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  // --- RESTORE: archived channel still exists → previous messages intact ---
  const existing = guild.channels.cache.get(oldChannelId);
  if (entry.archived && existing && typeof existing.permissionOverwrites?.set === 'function') {
    const channel = existing;
    const autoMs = Number(entry.meta && entry.meta.autoDelete) || 0;
    try {
      if (entry.name) await channel.setName(String(entry.name).slice(0, 100));
      await channel.permissionOverwrites.set(permissionOverwrites(guild, creatorId));
      await channel.setTopic(
        autoMs
          ? `⏳ auto-delete: ${new Date(Date.now() + autoMs).toLocaleString('en-GB', { hour12: false })}`
          : null
      );
    } catch (err) {
      logger.error('Ticket restore failed', err);
      return respond(interaction, {
        embeds: [errorEmbed('Tickets', 'Reopen Failed', 'Could not restore the archived channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    db.markTicketOpen(oldChannelId);
    try { fs.unlinkSync(historyFile(oldChannelId)); } catch { /* ignore */ }
    activity.set(channel.id, Date.now());
    const serial = (entry.meta && entry.meta.serial) || 'NX-REOPEN';
    await sendReopenWelcome(
      channel,
      creatorId,
      serial,
      (entry.meta && entry.meta.reason) || 'No reason provided'
    );
    logger.info(`Ticket ${serial} restored → #${channel.name} by ${interaction.user.id}`);
    return respond(interaction, {
      embeds: [
        successEmbed(
          'Tickets',
          'Reopened',
          `${quote(`Previous messages preserved — ticket is back: <#${channel.id}>`)}`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  // --- FALLBACK: channel was hard-deleted (old entries) → fresh channel ---
  let username = 'member';
  try {
    const u = await interaction.client.users.fetch(creatorId);
    username = sanitizeName(u.username);
  } catch { /* keep fallback */ }

  const serial = (entry.meta && entry.meta.serial) || 'NX-REOPEN';
  const name = String(entry.name || `ticket-${serial}-${username}`).slice(0, 100);

  let channel;
  try {
    channel = await createTicketChannel(guild, {
      name,
      userId: creatorId,
      type: entry.type || 'support',
      meta: { ...(entry.meta || {}), reopenedAt: Date.now() },
    });
  } catch (err) {
    logger.error('Ticket reopen failed', err);
    return respond(interaction, {
      embeds: [errorEmbed('Tickets', 'Reopen Failed', 'Could not recreate the ticket channel.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  db.removeTicket(oldChannelId);

  // Replay the conversation captured at close so the old chat comes back
  let restored = 0;
  const hp = historyFile(oldChannelId);
  if (fs.existsSync(hp)) {
    restored = await replayHistory(channel, hp);
    try { fs.unlinkSync(hp); } catch { /* ignore */ }
  }

  await sendReopenWelcome(
    channel,
    creatorId,
    serial,
    (entry.meta && entry.meta.reason) || 'No reason provided'
  );

  const autoMs = Number(entry.meta && entry.meta.autoDelete) || 0;
  if (autoMs) {
    try {
      const when = new Date(Date.now() + autoMs).toLocaleString('en-GB', { hour12: false });
      await channel.setTopic(`⏳ auto-delete: ${when}`);
    } catch { /* ignore */ }
  }

  logger.info(`Ticket ${serial} reopened → #${channel.name} by ${interaction.user.id}`);
  return respond(interaction, {
    embeds: [
      successEmbed(
        'Tickets',
        'Reopened',
        `${quote(
          restored > 0
            ? `${restored} previous messages restored — ticket is back: <#${channel.id}>`
            : `Ticket is back: <#${channel.id}>`
        )}`
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function handleButton(interaction) {
  const action = interaction.customId.split(':')[1];
  if (action === 'open') return require('../commands/Utility/ticket').openFromButton(interaction);
  if (action === 'partner') {
    return require('../commands/Utility/ticket').openFromButton(interaction, 'Partnership — Work with Nexcord');
  }
  if (action === 'apply') {
    return require('../commands/Utility/ticket').openFromButton(interaction, 'Staff Application — Apply to join our team');
  }
  if (action === 'rules') return require('../commands/Utility/ticket').showRules(interaction);
  if (action === 'reopen') return reopenTicket(interaction, interaction.customId.split(':')[2]);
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
  transcriptDMPayload,
  ticketLogPayload,
};
