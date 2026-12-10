'use strict';

/**
 * /upi qr — UPI QR slot system (slots 1–4).
 *   /upi qr set <slot> <upi_id>   — save a UPI ID
 *   /upi qr slot <slot>           — display a saved UPI ID
 */

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const logger = require('../../utils/logger');

function validSlot(slot) {
  return Number.isInteger(slot) && slot >= 1 && slot <= 4;
}

function setSlot(interaction, slot, upiId) {
  if (!validSlot(slot)) {
    return respond(interaction, {
      embeds: [errorEmbed('UPI QR', 'Invalid Slot', 'Slots range from **1 to 4** only.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  const clean = upiId.trim();
  if (!clean || clean.length > 100) {
    return respond(interaction, {
      embeds: [errorEmbed('UPI QR', 'Invalid UPI ID', 'Provide a valid UPI ID (e.g. `name@upi`).')],
      flags: MessageFlags.Ephemeral,
    });
  }

  db.config.update((cfg) => {
    cfg.upiSlots = cfg.upiSlots || { 1: '', 2: '', 3: '', 4: '' };
    cfg.upiSlots[slot] = clean;
    return cfg;
  });
  logger.info(`UPI slot ${slot} set to ${clean}`);

  return respond(interaction, {
    embeds: [
      successEmbed(
        'UPI QR',
        `UPI ID Saved — Slot ${slot}`,
        `${DIVIDER}\n**Slot:** ${slot}\n**UPI ID:** \`${clean}\`\n\nCustomers will see this ID in their payment ticket.`
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

function showSlot(interaction, slot) {
  if (!validSlot(slot)) {
    return respond(interaction, {
      embeds: [errorEmbed('UPI QR', 'Invalid Slot', 'Slots range from **1 to 4** only.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  const cfg = db.config.load();
  const upiId = (cfg.upiSlots || {})[slot] || '';

  const embed = baseEmbed('UPI QR')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.legend} UPI QR · SLOT ${slot}`)
    .setDescription(
      upiId
        ? `${DIVIDER}\n${EMOJIS.gems} **UPI ID** — \`${upiId}\`\n${DIVIDER}\n` +
            `${EMOJIS.tick} **HOW TO PAY**\n` +
            `▸ Open any UPI app — GPay / PhonePe / Paytm.\n` +
            `▸ Pay to the UPI ID above.\n` +
            `▸ **Send a screenshot** inside your ticket.\n` +
            `${DIVIDER}\n${EMOJIS.standard} _Payment confirmation is handled by staff._`
        : `${DIVIDER}\n_${EMOJIS.caution} Slot ${slot} is empty — set it with \`/upi qr set ${slot} <upi_id>\`._`
    );

  return respond(interaction, { embeds: [embed], flags: MessageFlags.Ephemeral });
}

module.exports = {
  category: 'Admin',
  aliases: ['upi'],

  data: new SlashCommandBuilder()
    .setName('upi')
    .setDescription('UPI QR slot management')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommandGroup((group) =>
      group
        .setName('qr')
        .setDescription('UPI QR slots (1–4)')
        .addSubcommand((sub) =>
          sub
            .setName('set')
            .setDescription('Save a UPI ID into a slot')
            .addIntegerOption((o) => o.setName('slot_number').setDescription('Slot 1–4').setRequired(true).setMinValue(1).setMaxValue(4))
            .addStringOption((o) => o.setName('upi_id').setDescription('UPI ID (e.g. name@upi)').setRequired(true))
        )
        .addSubcommand((sub) =>
          sub
            .setName('slot')
            .setDescription('Display a saved UPI ID')
            .addIntegerOption((o) => o.setName('slot_number').setDescription('Slot 1–4').setRequired(true).setMinValue(1).setMaxValue(4))
        )
    ),

  async execute(interaction) {
    const group = interaction.options.getSubcommandGroup();
    const sub = interaction.options.getSubcommand();
    if (group !== 'qr') return;
    if (sub === 'set') return setSlot(interaction, interaction.options.getInteger('slot_number'), interaction.options.getString('upi_id'));
    if (sub === 'slot') return showSlot(interaction, interaction.options.getInteger('slot_number'));
  },

  async messageExecute(message, args) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { embeds: [errorEmbed('UPI QR', 'Admin Only', 'You need Administrator permission.')] });
    }
    const action = (args[0] || '').toLowerCase();
    const slot = Number.parseInt(args[1], 10);

    if (action === 'set') {
      const upiId = args[2];
      if (!upiId) return respond(message, { embeds: [errorEmbed('UPI QR', 'Usage', '`!upi set <slot> <upi_id>`')] });
      return setSlot({ reply: (p) => { const { flags, ephemeral, ...rest } = p || {}; return respond(message, rest); } }, slot, upiId);
    }
    if (action === 'slot') {
      if (!Number.isInteger(slot)) return respond(message, { embeds: [errorEmbed('UPI QR', 'Usage', '`!upi slot <1-4>`')] });
      return showSlot({ reply: (p) => { const { flags, ephemeral, ...rest } = p || {}; return respond(message, rest); } }, slot);
    }
    return respond(message, { embeds: [errorEmbed('UPI QR', 'Usage', '`!upi set <slot> <upi_id>` • `!upi slot <1-4>`')] });
  },
};
