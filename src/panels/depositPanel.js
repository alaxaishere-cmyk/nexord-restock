'use strict';

/**
 * Deposit Balance panel (ephemeral).
 * UPI / LTC → private "Deposit" ticket channel + ping.
 */

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { respond, boxify } = require('../utils/box');

const db = require('../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, attachImage } = require('../utils/embeds');
const { EMOJIS } = require('../utils/emojis');
const { TERMS, DEPOSIT_IMAGE } = require('../utils/constants');
const ticketManager = require('../utils/ticketManager');
const logger = require('../utils/logger');

async function send(interaction) {
  const embed = baseEmbed('Deposit')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.gift} DEPOSIT BALANCE`)
    .setDescription(
      `${DIVIDER}\n` +
        `> Top up your wallet — pay for products **instantly** at checkout.\n` +
        `> Pick a method below; a **private deposit ticket** will be opened for you.\n` +
        `${DIVIDER}`
    )
    .addFields(
      { name: `${EMOJIS.gems} Accepted`, value: 'UPI (India)  •  LTC (Global)', inline: true },
      { name: `${EMOJIS.check} Confirmation`, value: 'Send a screenshot in your ticket', inline: true }
    );

  const files = [];
  const img = attachImage(embed, DEPOSIT_IMAGE);
  if (img) files.push(img);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('deposit:upi')
      .setLabel('Deposit via UPI')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.gems),
    new ButtonBuilder()
      .setCustomId('deposit:ltc')
      .setLabel('Deposit via LTC')
      .setStyle(ButtonStyle.Primary)
      .setEmoji(EMOJIS.boost),
    new ButtonBuilder()
      .setCustomId('store:open')
      .setLabel('Back to Store')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJIS.cart)
  );

  const payload = { embeds: [embed], components: [row], files, flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) return respond(interaction, payload);
  return respond(interaction, payload);
}

async function openDepositTicket(interaction, method) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const cfg = db.config.load();
  const serial = db.formatSerial(db.nextSerial());
  const username = ticketManager.sanitizeName(interaction.user.username);
  const channelName = `Deposit-${serial}-${username}`.slice(0, 100);

  let channel;
  try {
    channel = await ticketManager.createTicketChannel(interaction.guild, {
      name: channelName,
      userId: interaction.user.id,
      type: 'deposit',
      meta: { serial, method, userId: interaction.user.id },
    });
  } catch (err) {
    logger.error('Deposit ticket creation failed', err);
    return respond(interaction, {
      embeds: [errorEmbed('Deposit', 'Failed', 'Could not create a deposit ticket. Please contact staff.')],
    });
  }

  const embed = baseEmbed('Deposit')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.gift} DEPOSIT · ${method.toUpperCase()}`)
    .setDescription(
      `${DIVIDER}\n` +
        `Hey <@${interaction.user.id}> — pay the amount you want to top up, then **send a screenshot** here.\n` +
        `${EMOJIS.tick} A staff member will credit your wallet.\n` +
        `${DIVIDER}\n${TERMS}`
    );

  if (method === 'upi') {
    const slots = [1, 2, 3, 4]
      .map((n) => ({ slot: n, id: cfg.upiSlots[n] }))
      .filter((s) => s.id);
    embed.addFields({
      name: `${EMOJIS.gems} UPI IDs`,
      value: slots.length
        ? slots.map((s) => `▸ Slot ${s.slot} — \`${s.id}\``).join('\n')
        : '_No UPI ID configured yet — staff has been notified._',
    });
  } else {
    embed.addFields({
      name: `${EMOJIS.boost} LTC Address`,
      value: cfg.ltcAddress ? `\`${cfg.ltcAddress}\`` : '_No LTC address configured yet — contact staff._',
    });
  }

  const files = [];
  const img = attachImage(embed, DEPOSIT_IMAGE);
  if (img) files.push(img);

  try {
    await channel.send(boxify({
      content: `<@${interaction.user.id}>`,
      embeds: [embed],
      components: [ticketManager.closeRow(), ticketManager.creditRow()],
      files,
      allowedMentions: { parse: ['users'] },
    }));
  } catch (err) {
    logger.error('Failed to post deposit embed', err);
  }

  logger.info(`Deposit ticket ${serial} (${method}) → #${channel.name}`);

  return respond(interaction, {
    embeds: [
      successEmbed(
        'Deposit',
        'Deposit Ticket Opened',
        `${EMOJIS.ticket} Head over to <#${channel.id}>, pay and **send a screenshot** to get credited.`
      ),
    ],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Open Ticket')
          .setURL(channel.url)
          .setStyle(ButtonStyle.Link)
          .setEmoji(EMOJIS.ticket)
      ),
    ],
  });
}

async function handleButton(interaction) {
  const action = interaction.customId.split(':')[1];
  if (action === 'upi') return openDepositTicket(interaction, 'upi');
  if (action === 'ltc') return openDepositTicket(interaction, 'ltc');
  throw new Error(`Unknown deposit action: ${action}`);
}

module.exports = { send, handleButton };
