'use strict';

/**
 * /store — posts the main store banner with a BUY PRODUCTS button.
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, attachImage } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const { TERMS, STORE_BANNER_IMAGE } = require('../../utils/constants');
const logger = require('../../utils/logger');

function buildBanner() {
  const embed = baseEmbed('Store')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.crypto} NEXORD DIGITAL`)
    .setDescription(
      `Premium digital goods with **instant delivery**, verified stock and secure payments.\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.energy} Instant • ${EMOJIS.chat} 24/7 Support • ${EMOJIS.gavel} Fair Prices\n` +
        `${DIVIDER}\n` +
        `Click **BUY PRODUCTS** below to browse the catalogue (private panel — only you can see it).`
    )
    .addFields(
      { name: 'Payments', value: 'UPI • LTC', inline: true },
      { name: 'Delivery', value: 'Instant', inline: true },
      { name: 'Support', value: 'Tickets', inline: true }
    );

  const files = [];
  const img = attachImage(embed, STORE_BANNER_IMAGE);
  if (img) files.push(img);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('store:open')
      .setLabel('BUY PRODUCTS')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.gavel)
  );

  return { embeds: [embed], components: [row], files };
}

async function postStore(target) {
  const payload = buildBanner();
  const sent = await target.send(payload);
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
      await postStore(interaction.channel);
      return interaction.reply({
        embeds: [successEmbed('Store', 'Store Posted', 'The store banner is live in this channel.')],
        ephemeral: true,
      });
    } catch (err) {
      logger.error('Failed to post store banner', err);
      return interaction.reply({
        embeds: [errorEmbed('Store', 'Failed', 'Could not post the store banner here (missing permissions?).')],
        ephemeral: true,
      });
    }
  },

  async messageExecute(message) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return message.reply({ embeds: [errorEmbed('Store', 'Admin Only', 'You need Administrator permission.') ] });
    }
    try {
      await postStore(message.channel);
    } catch (err) {
      logger.error('Failed to post store banner (prefix)', err);
      await message.reply({ embeds: [errorEmbed('Store', 'Failed', 'Could not post the store banner here.')] });
    }
  },
};
