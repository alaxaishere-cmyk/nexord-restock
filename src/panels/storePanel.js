'use strict';

/**
 * Auto-Buy Store panel (all interactions are EPHEMERAL to avoid channel spam).
 *
 * Flow:
 *   BUY PRODUCTS → Store Directory (stats, categories, select menu, pagination)
 *   → select product → Quantity modal → Payment buttons (UPI / LTC)
 *   → stock verified & decremented → private ticket `[Serial]-[Nick]-[Qty]x-[Payment]`
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits, MessageFlags } = require('discord.js');

const db = require('../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER, attachImage } = require('../utils/embeds');
const { EMOJIS } = require('../utils/emojis');
const {
  TERMS,
  CATEGORY_BANNERS,
  DEFAULT_CATEGORY,
  PAYMENT_TERMS_IMAGE,
  STORE_BANNER_IMAGE,
} = require('../utils/constants');
const ticketManager = require('../utils/ticketManager');
const logger = require('../utils/logger');

const PAGE_SIZE = 25;

/** Per-user directory state (ephemeral sessions). */
const sessions = new Map();

function getSession(userId) {
  if (!sessions.has(userId)) sessions.set(userId, { page: 0, category: 'All' });
  return sessions.get(userId);
}

/* ------------------------------------------------------------ helpers */

function allProducts() {
  return db.products.load().products;
}

function getCategories(products) {
  const seen = new Set();
  const cats = [];
  for (const p of products) {
    const c = (p.category || '').trim();
    if (c && !seen.has(c)) {
      seen.add(c);
      cats.push(c);
    }
  }
  return cats;
}

function statsFields(products) {
  const totalStock = products.reduce((sum, p) => sum + (p.stock || 0), 0);
  const speed = db.config.load().deliverySpeed || 'Instant';
  return [
    { name: `${EMOJIS.nitro} Active Products`, value: `\`${products.length}\``, inline: true },
    { name: `${EMOJIS.gems} Total Stock`, value: `\`${totalStock}\``, inline: true },
    { name: `${EMOJIS.legend} Delivery`, value: `\`${speed}\``, inline: true },
  ];
}

/* ------------------------------------------------------- directory view */

function buildDirectory(state) {
  const products = allProducts();
  const cats = ['All', ...getCategories(products)].slice(0, 5);
  if (!cats.includes(state.category)) state.category = 'All';

  const filtered =
    state.category === 'All' ? products : products.filter((p) => (p.category || '') === state.category);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  state.page = Math.min(Math.max(0, state.page), pageCount - 1);
  const slice = filtered.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);

  const embed = baseEmbed('Store')
    .setTitle(`${EMOJIS.cart} STORE DIRECTORY`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.shine} Premium catalogue — check out **instantly**.\n` +
        `${EMOJIS.tick} Category **${state.category}**  •  Page **${state.page + 1}/${pageCount}**\n` +
        `${DIVIDER}`
    )
    .addFields(statsFields(products));

  const files = [];
  const banner = attachImage(embed, STORE_BANNER_IMAGE);
  if (banner) files.push(banner);

  // Row 1 — category filter
  const catRow = new ActionRowBuilder().addComponents(
    cats.map((c) =>
      new ButtonBuilder()
        .setCustomId(`store:cat:${c}`)
        .setLabel(c)
        .setStyle(c === state.category ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(c === state.category)
    )
  );

  // Row 2 — product select menu (max 25/page)
  const select = new StringSelectMenuBuilder()
    .setCustomId('store:pick')
    .setPlaceholder(
      slice.length ? `Select a product (${filtered.length} available)` : 'No products in this category'
    )
    .setMinValues(1)
    .setMaxValues(1);

  if (slice.length) {
    select.addOptions(
      slice.map((p) => ({
        label: String(p.name).slice(0, 100),
        description: `₹${p.priceINR} • Stock: ${p.stock}`.slice(0, 100),
        value: p.id,
      }))
    );
  } else {
    select.setDisabled(true).addOptions([{ label: 'No products available', value: '__none__' }]);
  }
  const selectRow = new ActionRowBuilder().addComponents(select);

  // Row 3 — deposit + pagination
  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('store:deposit')
      .setLabel('Deposit Balance')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.gift),
    new ButtonBuilder()
      .setCustomId('store:page:prev')
      .setLabel('◂ Prev')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.page <= 0),
    new ButtonBuilder()
      .setCustomId('store:page:next')
      .setLabel('Next ▸')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(state.page >= pageCount - 1),
    new ButtonBuilder()
      .setCustomId('store:page:home')
      .setLabel('⌂ Home')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJIS.standard)
  );

  return { embeds: [embed], components: [catRow, selectRow, navRow], files };
}

async function sendDirectory(interaction, patch = {}) {
  const state = getSession(interaction.user.id);
  Object.assign(state, patch);
  const payload = buildDirectory(state);
  payload.flags = MessageFlags.Ephemeral;

  if (interaction.deferred || interaction.replied) return interaction.editReply(payload);
  return interaction.reply(payload);
}

/* ------------------------------------------------------ quantity modal */

async function askQuantity(interaction, productId) {
  const product = allProducts().find((p) => p.id === productId);
  if (!product) {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (product.stock <= 0) {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Out of Stock', `**${product.name}** is currently out of stock.`)],
      flags: MessageFlags.Ephemeral,
    });
  }

  const modal = new ModalBuilder()
    .setCustomId(`store:qty:${product.id}`)
    .setTitle(`Buy ${product.name}`.slice(0, 45))
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('qty')
          .setLabel('Quantity')
          .setPlaceholder(`How many? (stock: ${product.stock})`)
          .setStyle(TextInputStyle.Short)
          .setValue('1')
          .setRequired(true)
      )
    );
  await interaction.showModal(modal);
}

/* ------------------------------------------------------- payment step */

function paymentPayload(product, qty) {
  const totalINR = (product.priceINR * qty).toFixed(2);
  const totalUSD = (product.priceUSD * qty).toFixed(2);

  const embed = baseEmbed('Checkout')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.tick} PAYMENT METHODS`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.nitro} **${product.name}**  ×  \`${qty}\`\n` +
        `${EMOJIS.gems} Total  **₹${totalINR} / $${totalUSD}**\n` +
        `${EMOJIS.legend} Delivery  **${db.config.load().deliverySpeed || 'Instant'}** after confirmation\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.ticket} **TERMS & CONDITIONS**\n${TERMS}`
    );

  const files = [];
  const img = attachImage(embed, PAYMENT_TERMS_IMAGE);
  if (img) files.push(img);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`store:pay:upi:${product.id}:${qty}`)
      .setLabel('Pay with UPI')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.gems),
    new ButtonBuilder()
      .setCustomId(`store:pay:ltc:${product.id}:${qty}`)
      .setLabel('Pay with LTC')
      .setStyle(ButtonStyle.Primary)
      .setEmoji(EMOJIS.boost),
    new ButtonBuilder()
      .setCustomId('store:open')
      .setLabel('Back to Store')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji(EMOJIS.cart)
  );

  return { embeds: [embed], components: [row], files, flags: MessageFlags.Ephemeral };
}

/* ------------------------------------------------------ purchase flow */

async function completePurchase(interaction, method, productId, qty) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const product = allProducts().find((p) => p.id === productId);
  if (!product) {
    return interaction.editReply({
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
    });
  }
  if (!(qty >= 1) || !Number.isInteger(qty)) {
    return interaction.editReply({
      embeds: [errorEmbed('Store', 'Invalid Quantity', 'Quantity must be a whole number ≥ 1.')],
    });
  }

  // --- Atomically verify + decrement stock -----------------------------
  let ok = true;
  try {
    db.products.update((doc) => {
      const p = doc.products.find((x) => x.id === productId);
      if (!p) {
        ok = false;
        return;
      }
      if (p.stock < qty) {
        ok = false;
        return;
      }
      p.stock -= qty;
    });
  } catch (err) {
    logger.error('Stock decrement failed', err);
    ok = false;
  }

  if (!ok) {
    return interaction.editReply({
      embeds: [
        errorEmbed(
          'Store',
          'Insufficient Stock',
          `Only **${product.stock}** left of **${product.name}** — stock may have just sold out.`
        ),
      ],
    });
  }

  // --- Serial + ticket channel ----------------------------------------
  const serial = db.formatSerial(db.nextSerial());
  const nick = ticketManager.sanitizeName(product.nickname || product.name);
  const channelName = `[${serial}]-${nick}-${qty}x-${method.toUpperCase()}`.slice(0, 100);

  let channel;
  try {
    channel = await ticketManager.createTicketChannel(interaction.guild, {
      name: channelName,
      userId: interaction.user.id,
      type: 'order',
      meta: { serial, productId, product: product.name, qty, method, userId: interaction.user.id },
    });
  } catch (err) {
    // Refund the stock if channel creation failed — never lose inventory.
    logger.error('Ticket channel creation failed — restocking', err);
    db.products.update((doc) => {
      const p = doc.products.find((x) => x.id === productId);
      if (p) p.stock += qty;
    });
    return interaction.editReply({
      embeds: [errorEmbed('Store', 'Order Failed', 'Could not create your ticket. Stock was refunded. Please try again.')],
    });
  }

  // --- Order embed inside the ticket -----------------------------------
  const totalINR = (product.priceINR * qty).toFixed(2);
  const totalUSD = (product.priceUSD * qty).toFixed(2);
  const orderEmbed = baseEmbed('Order')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.ticket} ORDER · ${serial}`)
    .setDescription(
      `${DIVIDER}\n` +
        `Hey <@${interaction.user.id}> — your order is **reserved**.\n` +
        `${EMOJIS.gems} Pay exactly **₹${totalINR} / $${totalUSD}**\n` +
        `${EMOJIS.legend} Then send a **screenshot** here to confirm.\n` +
        `${DIVIDER}\n` +
        `${TERMS}`
    )
    .addFields(
      { name: `${EMOJIS.nitro} Product`, value: `**${product.name}**`, inline: true },
      { name: `${EMOJIS.gems2} Quantity`, value: `**${qty}**`, inline: true },
      { name: `${EMOJIS.tick} Payment`, value: `**${method.toUpperCase()}**`, inline: true },
      { name: `${EMOJIS.standard} Unit Price`, value: `₹${product.priceINR} / $${product.priceUSD}`, inline: true },
      { name: `${EMOJIS.legend} Total`, value: `₹${totalINR} / $${totalUSD}`, inline: true },
      { name: `${EMOJIS.ticket} Serial`, value: `\`${serial}\``, inline: true }
    );

  if (method === 'upi') {
    const cfg = db.config.load();
    const slots = [1, 2, 3, 4].map((n) => cfg.upiSlots[n]).filter(Boolean);
    orderEmbed.addFields({
      name: `${EMOJIS.gems} UPI IDs`,
      value: slots.length
        ? slots.map((id, i) => `▸ Slot ${i + 1} — \`${id}\``).join('\n')
        : '_No UPI ID configured — contact staff._',
    });
  } else {
    const ltc = db.config.load().ltcAddress;
    orderEmbed.addFields({
      name: `${EMOJIS.boost} LTC Address`,
      value: ltc ? `\`${ltc}\`` : '_No LTC address configured — contact staff._',
    });
  }

  const bannerName =
    (product.banner && /^[\w\-.]+\.(png|jpg|jpeg|webp|gif)$/i.test(product.banner) && product.banner) ||
    CATEGORY_BANNERS[product.category] ||
    DEFAULT_CATEGORY;
  const files = [];
  const img = attachImage(orderEmbed, bannerName);
  if (img) files.push(img);

  try {
    await channel.send({
      content: `<@${interaction.user.id}>`,
      embeds: [orderEmbed],
      components: [ticketManager.closeRow()],
      files,
      allowedMentions: { parse: ['users'] },
    });
  } catch (err) {
    logger.error('Failed to post order embed', err);
  }

  logger.info(`Order ${serial}: ${qty}x ${product.name} via ${method} → #${channel.name}`);

  return interaction.editReply({
    embeds: [
      successEmbed(
        'Store',
        'Order Placed!',
        `${EMOJIS.ticket} Ticket → <#${channel.id}>\n${EMOJIS.tick} Serial \`${serial}\` — complete your payment inside.`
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

/* ---------------------------------------------------- router: buttons */

async function handleButton(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[1];

  switch (action) {
    case 'open':
      return sendDirectory(interaction, { page: 0 });

    case 'cat':
      return sendDirectory(interaction, { category: parts.slice(2).join(':'), page: 0 });

    case 'page': {
      const state = getSession(interaction.user.id);
      if (parts[2] === 'prev') state.page -= 1;
      else if (parts[2] === 'next') state.page += 1;
      else state.page = 0;
      return sendDirectory(interaction, {});
    }

    case 'deposit': {
      const depositPanel = require('./depositPanel');
      return depositPanel.send(interaction);
    }

    case 'pay': {
      const [, , method, productId, qtyRaw] = parts;
      return completePurchase(interaction, method, productId, Number.parseInt(qtyRaw, 10));
    }

    default:
      throw new Error(`Unknown store button action: ${action}`);
  }
}

/* ----------------------------------------------------- router: select */

async function handleSelect(interaction) {
  const productId = interaction.values?.[0];
  if (!productId || productId === '__none__') {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Nothing Selected', 'Pick a product from the list.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  return askQuantity(interaction, productId);
}

/* ------------------------------------------------------ router: modal */

async function handleModal(interaction) {
  const parts = interaction.customId.split(':');
  if (parts[1] !== 'qty') throw new Error(`Unknown store modal: ${interaction.customId}`);

  const productId = parts[2];
  const qty = Number.parseInt(interaction.fields.getTextInputValue('qty'), 10);
  const product = allProducts().find((p) => p.id === productId);

  if (!product) {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!Number.isInteger(qty) || qty < 1) {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Invalid Quantity', 'Enter a whole number greater than 0.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (qty > product.stock) {
    return interaction.reply({
      embeds: [errorEmbed('Store', 'Not Enough Stock', `Only **${product.stock}** available.`)],
      flags: MessageFlags.Ephemeral,
    });
  }

  return interaction.reply(paymentPayload(product, qty));
}

/** Entry point used by /catalog — fresh directory view. */
async function open(interaction) {
  return sendDirectory(interaction, { page: 0, category: 'All' });
}

module.exports = { open, handleButton, handleSelect, handleModal, sendDirectory };
