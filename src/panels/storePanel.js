'use strict';

/**
 * Auto-Buy Store panel (all interactions are EPHEMERAL to avoid channel spam).
 *
 * Views (select menu navigates, buttons filter) — matches the reference
 * Store Directory layout:
 *   HOME  → tagline + guide + FX line + thin divider →
 *           Live Catalogue Overview stats + Categories list + banner/logo
 *   CAT   → one category's product list (select picks a product)
 *   LIST  → All Items / In Stock Only flat views
 *
 * Flow: pick product → Quantity modal → Payment buttons (UPI / LTC)
 *       → stock verified & decremented → private ticket [Serial]-[Nick]-[Qty]x-[Payment]
 * Idle: a session untouched for 1h resets back to Home on the next interaction.
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require('discord.js');
const { respond, boxify, box } = require('../utils/box');

const db = require('../utils/database');
const {
  baseEmbed,
  successEmbed,
  errorEmbed,
  colors,
  DIVIDER,
  attachImage,
  attachThumbnail,
} = require('../utils/embeds');
const { EMOJIS } = require('../utils/emojis');
const {
  TERMS,
  CATEGORY_BANNERS,
  DEFAULT_CATEGORY,
  PAYMENT_TERMS_IMAGE,
  STORE_BANNER_IMAGE,
  LOGO_IMAGE,
  categoryEmoji,
} = require('../utils/constants');
const { getUsdInr } = require('../utils/fx');
const { storeUrl } = require('../utils/links');
const ticketManager = require('../utils/ticketManager');
const logger = require('../utils/logger');

const PRODUCTS_BANNER = 'products-banner.png';
const PAGE_SIZE = 12; // products per page (select: Home + ≤12)
const IDLE_MS = 60 * 60 * 1000; // 1h untouched → back to Home
const THIN_DIVIDER = '─'.repeat(40);
const HOME_GUIDE =
  '→ Pick a category from the menu or browse quickly below *(returns to Home after 1h idle)*';

/** Per-user directory state (ephemeral sessions). */
const sessions = new Map();

function getSession(userId) {
  if (!sessions.has(userId)) {
    sessions.set(userId, { view: 'home', category: null, page: 0, lastActive: Date.now() });
  }
  return sessions.get(userId);
}

/** Session with the 1h-idle → Home reset applied before routing. */
function touch(userId) {
  const state = getSession(userId);
  if (Date.now() - state.lastActive > IDLE_MS) {
    state.view = 'home';
    state.category = null;
    state.page = 0;
  }
  state.lastActive = Date.now();
  return state;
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

/** Price display: whole numbers drop decimals, fractions keep 2 (₹5.20, $0.05). */
function fmt(n) {
  const num = Number(n) || 0;
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

/** Ref semantics: Unlimited is counted separately from Ready/OOS. */
function catalogueStats(products) {
  let ready = 0;
  let oos = 0;
  let unlimited = 0;
  for (const p of products) {
    if (p.unlimited) unlimited += 1;
    else if (p.stock > 0) ready += 1;
    else oos += 1;
  }
  return { total: products.length, ready, oos, unlimited };
}

/** Join lines under Discord's 1024-char field cap, appending … on cut. */
function joinCapped(lines, limit = 1000) {
  const out = [];
  let len = 0;
  for (const line of lines) {
    if (len + line.length + 1 > limit) break;
    out.push(line);
    len += line.length + 1;
  }
  if (out.length < lines.length) out.push('…');
  return out.join('\n');
}

/** `🔹 AI Tools — \`1\` items (\`0\` ready) • from \`$1 / ₹104\`` */
function categoryLines(products, cats) {
  const lines = [];
  for (const c of cats) {
    const items = products.filter((p) => (p.category || '') === c);
    if (!items.length) continue;
    const ready = items.filter((p) => !p.unlimited && p.stock > 0).length;
    const cheapest = items.reduce((min, p) => (p.priceINR < min.priceINR ? p : min), items[0]);
    lines.push(
      `${categoryEmoji(c)} ${c} — \`${items.length}\` items (\`${ready}\` ready) • from \`$${fmt(cheapest.priceUSD)} / ₹${fmt(cheapest.priceINR)}\``
    );
  }
  return joinCapped(lines);
}

/** `▸ **Name** — \`₹5 / $0.05\` — \`× 3\`` (∞ for unlimited) */
function productLines(list) {
  return joinCapped(
    list.map(
      (p) =>
        `▸ **${p.name}** — \`₹${fmt(p.priceINR)} / $${fmt(p.priceUSD)}\` — ${p.unlimited ? '`∞`' : `\`× ${p.stock}\``}`
    )
  );
}

/** Shared chrome: bold tagline + guide line + payments & live FX + thin divider. */
async function directoryDescription(guideLine) {
  const fx = await getUsdInr();
  return (
    `**Live Synced Catalogue • Instant Auto-Delivery**\n` +
    `${guideLine}\n` +
    `Payments via UPI (INR), Litecoin & Crypto · Live FX: \`1 USD = ₹${fx.toFixed(2)}\`\n` +
    THIN_DIVIDER
  );
}

function homeOption() {
  return {
    label: 'Home Page (Store Directory)',
    value: 'home',
    emoji: { name: '👑' },
    description: 'Back to the store overview',
  };
}

/** Ref button row: All Products · In Stock Only · All Items · Open Store ↗ */
function viewButtons(guild) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('store:view:home')
      .setLabel('All Products')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📦'),
    new ButtonBuilder()
      .setCustomId('store:view:stock')
      .setLabel('In Stock Only')
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅'),
    new ButtonBuilder()
      .setCustomId('store:view:all')
      .setLabel('All Items')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🧾'),
    new ButtonBuilder()
      .setLabel('Open Store')
      .setURL(storeUrl(guild))
      .setStyle(ButtonStyle.Link)
      .setEmoji('🛒')
  );
}

function navButtons(state) {
  return new ActionRowBuilder().addComponents(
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
      .setDisabled(state.page >= (state.pageCount || 1) - 1),
    new ButtonBuilder()
      .setCustomId('store:view:home')
      .setLabel('⌂ Home')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🏠')
  );
}

/** Shared chrome: tagline + guide + payments & live FX (box sections). */
async function chromeText(guideLine) {
  const fx = await getUsdInr();
  return (
    `**Live Synced Catalogue • Instant Auto-Delivery**\n` +
    `${guideLine}\n` +
    `Payments via UPI (INR), Litecoin & Crypto · Live FX: \`1 USD = ₹${fx.toFixed(2)}\``
  );
}

/** HOME — reference container: heading, banner, chrome, stats, categories. */
async function buildHome(state, guild) {
  const products = allProducts();
  const cats = getCategories(products);
  const s = catalogueStats(products);

  const b = box('Store')
    .heading('👑 Nexord | Store Directory')
    .rule()
    .image(PRODUCTS_BANNER)
    .rule()
    .text(await chromeText(HOME_GUIDE))
    .rule()
    .line(
      '📊 Live Catalogue Overview',
      `📦 Total Products: \`${s.total}\`　　✅ Ready: \`${s.ready}\`　　⚡ Unlimited: \`${s.unlimited}\`　　🕐 OOS: \`${s.oos}\``
    )
    .line('🗂️ Categories', cats.length ? categoryLines(products, cats) : '_No products yet — add some with `/product`._');

  const options = [homeOption()];
  for (const c of cats.slice(0, 22)) {
    const count = products.filter((p) => (p.category || '') === c).length;
    options.push({
      label: c.slice(0, 100),
      value: `cat:${c}`.slice(0, 100),
      emoji: { name: categoryEmoji(c) },
      description: `${count} items`.slice(0, 100),
    });
  }
  options.push({ label: 'Deposit Balance', value: 'deposit', emoji: { name: '💰' }, description: 'Top up your wallet' });

  const select = new StringSelectMenuBuilder()
    .setCustomId('store:pick')
    .setPlaceholder('👑 Home Page (Store Directory)')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(options);

  return b
    .row(new ActionRowBuilder().addComponents(select))
    .row(viewButtons(guild))
    .payload();
}

/** CAT / LIST views — product browse + select-to-buy + nav row (container). */
async function buildList(state, guild) {
  const products = allProducts();
  let list;
  let fieldName;
  let placeholder;
  let viewLabel;

  if (state.view === 'category' && state.category) {
    list = products.filter((p) => (p.category || '') === state.category);
    fieldName = `${categoryEmoji(state.category)} ${state.category}`;
    placeholder = `${state.category} — select a product`;
    viewLabel = `**${state.category}**`;
  } else if (state.view === 'stock') {
    list = products.filter((p) => p.unlimited || p.stock > 0);
    fieldName = '✅ In Stock Only';
    placeholder = 'In Stock Only — select a product';
    viewLabel = '**In Stock Only**';
  } else {
    state.view = 'all';
    list = products;
    fieldName = '🧾 All Items';
    placeholder = 'All Items — select a product';
    viewLabel = '**All Items**';
  }

  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  state.page = Math.min(Math.max(0, state.page), pageCount - 1);
  state.pageCount = pageCount;
  const slice = list.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);

  const guide = `→ Viewing ${viewLabel} • \`${list.length}\` items • Page **${state.page + 1}/${pageCount}** *(returns to Home after 1h idle)*`;

  const b = box('Store')
    .heading('👑 Nexord | Store Directory')
    .rule()
    .image(PRODUCTS_BANNER)
    .rule()
    .text(await chromeText(guide))
    .rule()
    .line(fieldName, slice.length ? productLines(slice) : '_Nothing here yet — add products with `/product`._');

  const options = [homeOption()];
  for (const p of slice) {
    options.push({
      label: String(p.name).slice(0, 100),
      value: String(p.id).slice(0, 100),
      emoji: { name: categoryEmoji(p.category) },
      description: `₹${fmt(p.priceINR)} • ${p.unlimited ? 'stock ∞' : `stock ${p.stock}`}`.slice(0, 100),
    });
  }
  if (!slice.length) {
    options.push({ label: 'No products available', value: '__none__', description: 'Try another view' });
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId('store:pick')
    .setPlaceholder(placeholder.slice(0, 150))
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(options);

  return b
    .row(new ActionRowBuilder().addComponents(select))
    .row(viewButtons(guild))
    .row(navButtons(state))
    .payload();
}

/** PUBLIC panel for /catalog setup — reference layout, seen by everyone. */
function buildPublicPanel() {
  const products = allProducts();
  const cats = getCategories(products);

  const options = [];
  if (cats.length) {
    for (const c of cats.slice(0, 24)) {
      const count = products.filter((p) => (p.category || '') === c).length;
      options.push({
        label: c.slice(0, 100),
        value: `cat:${c}`.slice(0, 100),
        emoji: { name: categoryEmoji(c) },
        description: `${count} items`.slice(0, 100),
      });
    }
  } else {
    for (const p of products.slice(0, 24)) {
      options.push({
        label: String(p.name).slice(0, 100),
        value: String(p.id).slice(0, 100),
        emoji: { name: categoryEmoji(p.category) },
        description: `₹${fmt(p.priceINR)}`.slice(0, 100),
      });
    }
  }
  if (!options.length) {
    options.push({ label: 'No products yet', value: '__none__', description: 'Add products with /product' });
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId('store:pick')
    .setPlaceholder('Select a product')
    .setMinValues(1)
    .setMaxValues(1)
    .addOptions(options);

  return box('Catalog')
    .heading('👑 Nexord - Products')
    .rule()
    .image(PRODUCTS_BANNER)
    .rule()
    .quote('Click on **Select a product** to view **product, info and prices!**')
    .rule()
    .row(new ActionRowBuilder().addComponents(select))
    .payload();
}

/** /catalog setup — posts the public panel to the current channel. */
async function postPublic(interaction) {
  const payload = buildPublicPanel();
  await interaction.channel.send(payload);
  logger.info(`Public catalog panel posted by ${interaction.user.id} → #${interaction.channel.name}`);
  return respond(interaction, {
    embeds: [
      successEmbed(
        'Catalog',
        'Public Panel Posted',
        `Everyone can see the **Store Directory** below — clicks open **private** views.`
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

async function sendDirectory(interaction, patch = {}) {
  const state = touch(interaction.user.id);
  Object.assign(state, patch);
  const payload =
    state.view === 'home'
      ? await buildHome(state, interaction.guild)
      : await buildList(state, interaction.guild);
  payload.flags = MessageFlags.Ephemeral;

  if (interaction.deferred || interaction.replied) return respond(interaction, payload);
  return respond(interaction, payload);
}

/* ------------------------------------------------------ quantity modal */

async function askQuantity(interaction, productId) {
  const product = allProducts().find((p) => p.id === productId);
  if (!product) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!product.unlimited && product.stock <= 0) {
    return respond(interaction, {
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
          .setPlaceholder(`How many? (${product.unlimited ? 'unlimited stock' : `stock: ${product.stock}`})`)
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
  await interaction.deferReply({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });

  const product = allProducts().find((p) => p.id === productId);
  if (!product) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
    });
  }
  if (!(qty >= 1) || !Number.isInteger(qty)) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Invalid Quantity', 'Quantity must be a whole number ≥ 1.')],
    });
  }

  // --- Atomically verify + decrement stock (unlimited never decrements) ---
  let ok = true;
  try {
    db.products.update((doc) => {
      const p = doc.products.find((x) => x.id === productId);
      if (!p) {
        ok = false;
        return;
      }
      if (!p.unlimited && p.stock < qty) {
        ok = false;
        return;
      }
      if (!p.unlimited) p.stock -= qty;
    });
  } catch (err) {
    logger.error('Stock decrement failed', err);
    ok = false;
  }

  if (!ok) {
    return respond(interaction, {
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
      if (p && !p.unlimited) p.stock += qty;
    });
    return respond(interaction, {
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
    (product.banner && /^[\w\-]+\.(png|jpg|jpeg|webp|gif)$/i.test(product.banner) && product.banner) ||
    CATEGORY_BANNERS[product.category] ||
    DEFAULT_CATEGORY;
  const files = [];
  const img = attachImage(orderEmbed, bannerName);
  if (img) files.push(img);

  try {
    await channel.send(boxify({
      content: `<@${interaction.user.id}>`,
      embeds: [orderEmbed],
      components: [ticketManager.closeRow()],
      files,
      allowedMentions: { parse: ['users'] },
    }));
  } catch (err) {
    logger.error('Failed to post order embed', err);
  }

  logger.info(`Order ${serial}: ${qty}x ${product.name} via ${method} → #${channel.name}`);

  return respond(interaction, {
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
      return sendDirectory(interaction, { view: 'home', category: null, page: 0 });

    case 'view': {
      const v = parts[2];
      if (v === 'home') return sendDirectory(interaction, { view: 'home', category: null, page: 0 });
      return sendDirectory(interaction, {
        view: v === 'stock' ? 'stock' : 'all',
        category: null,
        page: 0,
      });
    }

    case 'cat':
      return sendDirectory(interaction, { view: 'category', category: parts.slice(2).join(':'), page: 0 });

    case 'page': {
      if (parts[2] === 'home') {
        return sendDirectory(interaction, { view: 'home', category: null, page: 0 });
      }
      const state = touch(interaction.user.id);
      if (parts[2] === 'prev') state.page -= 1;
      else state.page += 1;
      return sendDirectory(interaction, {});
    }

    case 'deposit': {
      const depositPanel = require('./depositPanel');
      return depositPanel.send(interaction);
    }

    case 'notify': {
      const productId = parts[2];
      const { toggleNotify } = require('../utils/restock');
      const product = allProducts().find((p) => p.id === productId);
      const label = product ? product.name : productId;
      const state = toggleNotify(productId, interaction.user.id);
      return respond(interaction, {
        embeds: [
          state === 'on'
            ? successEmbed('Restock', 'Notifications Enabled', `🔔 You'll get pinged when **${label}** restocks.`)
            : successEmbed('Restock', 'Notifications Disabled', `🔕 You won't be pinged for **${label}** anymore.`),
        ],
        flags: MessageFlags.Ephemeral,
      });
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
  const value = interaction.values && interaction.values[0];
  if (!value || value === '__none__') {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Nothing Selected', 'Pick a product from the list.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (value === 'home') return sendDirectory(interaction, { view: 'home', category: null, page: 0 });
  if (value === 'deposit') return require('./depositPanel').send(interaction);
  if (value.startsWith('cat:')) {
    return sendDirectory(interaction, { view: 'category', category: value.slice(4), page: 0 });
  }
  return askQuantity(interaction, value);
}

/* ------------------------------------------------------ router: modal */

async function handleModal(interaction) {
  const parts = interaction.customId.split(':');
  if (parts[1] !== 'qty') throw new Error(`Unknown store modal: ${interaction.customId}`);

  const productId = parts[2];
  const qty = Number.parseInt(interaction.fields.getTextInputValue('qty'), 10);
  const product = allProducts().find((p) => p.id === productId);

  if (!product) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Product Not Found', 'That product no longer exists.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!Number.isInteger(qty) || qty < 1) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Invalid Quantity', 'Enter a whole number greater than 0.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!product.unlimited && qty > product.stock) {
    return respond(interaction, {
      embeds: [errorEmbed('Store', 'Not Enough Stock', `Only **${product.stock}** available.`)],
      flags: MessageFlags.Ephemeral,
    });
  }

  return respond(interaction, paymentPayload(product, qty));
}

/** Entry point used by /catalog — fresh directory view. */
async function open(interaction) {
  return sendDirectory(interaction, { view: 'home', category: null, page: 0 });
}

module.exports = { open, handleButton, handleSelect, handleModal, sendDirectory, postPublic };
