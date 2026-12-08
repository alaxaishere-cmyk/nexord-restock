'use strict';

/**
 * Automatic restock alerts: pings @here in the configured channel
 * whenever an admin adds stock via `/product stock`.
 */

const { baseEmbed, colors, attachImage } = require('./embeds');
const { EMOJIS } = require('./emojis');
const { CATEGORY_BANNERS, DEFAULT_CATEGORY } = require('./constants');
const db = require('./database');
const logger = require('./logger');

/**
 * @param {import('discord.js').Guild} guild
 * @param {{name:string, category?:string, banner?:string, stock:number, priceINR:number, priceUSD:number}} product
 * @param {number} amountAdded
 */
async function notifyRestock(guild, product, amountAdded) {
  try {
    const cfg = db.config.load();
    if (!cfg.restockChannel) return;

    const channel =
      guild.channels.cache.get(cfg.restockChannel) ||
      (await guild.channels.fetch(cfg.restockChannel).catch(() => null));
    if (!channel || !channel.isTextBased()) {
      logger.warn('Restock channel missing or not text-based — skipping alert.');
      return;
    }

    const bannerName =
      (product.banner && /^[\w\-.]+\.(png|jpg|jpeg|webp|gif)$/i.test(product.banner) && product.banner) ||
      CATEGORY_BANNERS[product.category] ||
      DEFAULT_CATEGORY;

    const embed = baseEmbed('Restock')
      .setColor(colors.success)
      .setTitle(`${EMOJIS.boost} RESTOCK ALERT`)
      .setDescription(
        `${'━━━━━━━━━━━━━━━━━━━━'}\n${EMOJIS.legend} Fresh stock just dropped — grab it before it's gone!`
      )
      .addFields(
        { name: `${EMOJIS.nitro} Product`, value: `**${product.name}**`, inline: true },
        { name: `${EMOJIS.gems2} Amount Added`, value: `**+${amountAdded}**`, inline: true },
        { name: `${EMOJIS.gems} Total Available`, value: `**${product.stock}**`, inline: true },
        {
          name: `${EMOJIS.tick} Price`,
          value: `₹${product.priceINR} / $${product.priceUSD}`,
          inline: true,
        },
        { name: `${EMOJIS.standard} Category`, value: product.category || 'General', inline: true },
      );

    const file = attachImage(embed, bannerName); // sets embed image only when the asset exists
    const payload = {
      content: '@here',
      embeds: [embed],
      allowedMentions: { parse: ['here'] },
    };
    if (file) payload.files = [file];

    await channel.send(payload);
    logger.info(`Restock alert sent for ${product.name} (+${amountAdded}).`);
  } catch (err) {
    logger.error('Failed to send restock alert', err);
  }
}

module.exports = { notifyRestock };
