'use strict';

/**
 * /store — posts the main store banner with a BUY PRODUCTS button.
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle, MessageFlags } = require('discord.js');
const { respond, boxify, loadingPayload } = require('../../utils/box');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, attachImage } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const { TERMS, STORE_BANNER_IMAGE } = require('../../utils/constants');
const logger = require('../../utils/logger');

function buildBanner() {
  const embed = baseEmbed('Store')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.cart} NEXORD DIGITAL`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.legend} Premium digital goods — **instant delivery**, verified stock, secure payments.\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.boost} Instant Delivery   ${EMOJIS.tick} Verified Stock   ${EMOJIS.ticket} 24/7 Tickets\n` +
        `${DIVIDER}\n` +
        `> Hit **BUY PRODUCTS** below — the catalogue opens as a **private panel**, only you can see it.`
    )
    .addFields(
      { name: `${EMOJIS.gems} Payments`, value: 'UPI  •  LTC', inline: true },
      { name: `${EMOJIS.legend} Delivery`, value: 'Instant', inline: true },
      { name: `${EMOJIS.ticket} Support`, value: 'Private Tickets', inline: true }
    );

  const files = [];
  const img = attachImage(embed, STORE_BANNER_IMAGE);
  if (img) files.push(img);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('store:open')
      .setLabel('BUY PRODUCTS')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.cart)
  );

  return { embeds: [embed], components: [row], files };
}

async function postStore(target) {
  const payload = buildBanner();
  const sent = await target.send(boxify(payload));
  db.config.update((cfg) => {
    cfg.storeChannel = target.id;
    return cfg;
  });
  logger.info(`Store banner posted in #${target.name} (${sent.id})`);
  return sent;
}

module.exports = {
  category: 'Admin',
  aliases: ['store', 'shop'],

  data: new SlashCommandBuilder()
    .setName('store')
    .setDescription('Post the main store banner with a BUY PRODUCTS button')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    try {
      await respond(interaction, loadingPayload('Posting the store banner…'));
      await postStore(interaction.channel);
      return respond(interaction, {
        embeds: [successEmbed('Store', 'Store Posted', 'The store banner is live in this channel.')],
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      logger.error('Failed to post store banner', err);
      return respond(interaction, {
        embeds: [errorEmbed('Store', 'Failed', 'Could not post the store banner here (missing permissions?).')],
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { embeds: [errorEmbed('Store', 'Admin Only', 'You need Administrator permission.') ] });
    }
    try {
      await postStore(message.channel);
    } catch (err) {
      logger.error('Failed to post store banner (prefix)', err);
      await respond(message, { embeds: [errorEmbed('Store', 'Failed', 'Could not post the store banner here.')] });
    }
  },
};
