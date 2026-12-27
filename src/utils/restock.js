'use strict';

/**
 * Automatic restock alerts: pings @here in the configured channel
 * whenever an admin adds stock via `/product stock`.
 *
 * Reference style (LIVE RESTOCK ALERT):
 *   @here + gold embed → bold product line → boxed stat lines
 *   → banner image → [Buy in Shop (link)] [Notify Future Restocks]
 *
 * "Notify Future Restocks" opt-ins live in data/restock-notify.json;
 * opted-in users are mentioned alongside @here on the next alert.
 */

const fs = require('fs');
const path = require('path');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

const { baseEmbed, attachImage } = require('./embeds');
const { CATEGORY_BANNERS, DEFAULT_CATEGORY } = require('./constants');
const { storeUrl } = require('./links');
const { boxify } = require('./box');
const db = require('./database');
const logger = require('./logger');

const NOTIFY_FILE = path.join(__dirname, '..', 'data', 'restock-notify.json');
const MAX_MENTIONS = 15;

/* ------------------------------------------- notify opt-in storage */

function loadNotify() {
  try {
    const raw = JSON.parse(fs.readFileSync(NOTIFY_FILE, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch (_) {
    return {};
  }
}

function saveNotify(data) {
  try {
    fs.mkdirSync(path.dirname(NOTIFY_FILE), { recursive: true });
    fs.writeFileSync(NOTIFY_FILE, `${JSON.stringify(data, null, 2)}\n`);
  } catch (err) {
    logger.error('Failed to save restock notify list', err);
  }
}

/** Users opted in for a product's restock pings. @param {string} productId */
function notifiedUsers(productId) {
  const list = loadNotify()[productId];
  return Array.isArray(list) ? list : [];
}

/**
 * Toggle a user's restock notifications for a product.
 * @returns {'on'|'off'} new state for this user
 */
function toggleNotify(productId, userId) {
  const data = loadNotify();
  const list = Array.isArray(data[productId]) ? data[productId] : [];
  const idx = list.indexOf(userId);
  let state;
  if (idx >= 0) {
    list.splice(idx, 1);
    state = 'off';
  } else {
    list.push(userId);
    state = 'on';
  }
  if (list.length) data[productId] = list;
  else delete data[productId];
  saveNotify(data);
  return state;
}

/* ------------------------------------------------------- the alert */

/**
 * @param {import('discord.js').Guild} guild
 * @param {{id?:string, name:string, category?:string, banner?:string, stock:number, unlimited?:boolean, priceINR:number, priceUSD:number}} product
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
      (product.banner && /^[\w\-]+\.(png|jpg|jpeg|webp|gif)$/i.test(product.banner) && product.banner) ||
      CATEGORY_BANNERS[product.category] ||
      DEFAULT_CATEGORY;

    const embed = baseEmbed('Restock')
      .setTitle('🛡️ Nexcord · LIVE RESTOCK ALERT')
      .setDescription(
        `⚡ **${product.name}** Restocked!\n\n` +
          `📦 Added: \`+${amountAdded} fresh units\`\n` +
          `⚡ Available Now: \`${product.unlimited ? '∞' : product.stock} units\`\n` +
          `🌐 Storefront: \`${guild.name}\`\n` +
          `💰 Price: \`₹${product.priceINR} ($${product.priceUSD})\``
      );

    const files = [];
    const file = attachImage(embed, bannerName);
    if (file) files.push(file);

    const opted = product.id ? notifiedUsers(product.id).slice(0, MAX_MENTIONS) : [];
    const content = ['@here', ...opted.map((id) => `<@${id}>`)].join('\n');

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setLabel('Buy in Shop')
        .setURL(storeUrl(guild))
        .setStyle(ButtonStyle.Link)
        .setEmoji('🛒'),
      new ButtonBuilder()
        .setCustomId(`store:notify:${product.id || 'unknown'}`)
        .setLabel('Notify Future Restocks')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⚡')
    );

    // v2 containers can't carry content — ping first, container panel second
    await channel.send({
      content,
      allowedMentions: { parse: ['here', 'users'] },
    });

    const payload = { embeds: [embed], components: [row] };
    if (files.length) payload.files = files;

    try {
      await channel.send(boxify(payload));
    } catch (containerError) {
      // Keep the restock notification useful if a Discord/V2 payload is
      // rejected (for example by an older gateway or a channel-specific
      // components setting). A legacy embed is still a valid alert.
      logger.warn(`Restock container fallback for ${product.name}: ${containerError.message}`);
      await channel.send({ embeds: [embed], components: [row], files });
    }
    logger.info(`Restock alert sent for ${product.name} (+${amountAdded}).`);
  } catch (err) {
    logger.error('Failed to send restock alert', err);
  }
}

module.exports = { notifyRestock, toggleNotify, notifiedUsers };
