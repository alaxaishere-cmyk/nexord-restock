'use strict';

/**
 * /product — catalogue management (add via modal prompts, stock, list, remove).
 * Also fires automatic restock alerts when stock is added.
 *
 * Starting Stock accepts `unlimited` (or inf/∞) → product.unlimited = true:
 * store shows ∞, purchases never decrement.
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder, MessageFlags } = require('discord.js');
const { respond, box } = require('../../utils/box');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const { notifyRestock } = require('../../utils/restock');
const ticketManager = require('../../utils/ticketManager');
const logger = require('../../utils/logger');

/** In-flight `/product add` drafts: userId -> draft */
const drafts = new Map();

/* ------------------------------------------------------------ helpers */

function findProduct(id) {
  return db.products.load().products.find((p) => p.id.toLowerCase() === String(id).toLowerCase());
}

function isNumber(v) {
  return v !== '' && Number.isFinite(Number(v));
}

async function ensureAdmin(message) {
  if (message.member?.permissions?.has(PermissionFlagsBits.Administrator)) return true;
  await respond(message, {
    embeds: [errorEmbed('Products', 'Admin Only', 'You need Administrator permission for that.')],
  });
  return false;
}

/* --------------------------------------------------- add: modal step 1 */

async function askStep1(interaction) {
  const modal = new ModalBuilder()
    .setCustomId('product:add:s1')
    .setTitle('Add Product (1/2)')
    .addComponents(
      row('name', 'Product Name', 'e.g. Nitro 1 Month', TextInputStyle.Short, true),
      row('nickname', 'Ticket Nickname', 'e.g. nitro1m', TextInputStyle.Short, true),
      row('category', 'Category', 'e.g. Nitro, Streaming, Gaming, Badges', TextInputStyle.Short, true),
      row('banner', 'Banner Image URL (optional)', 'https://… (blank = auto banner)', TextInputStyle.Short, false)
    );
  await interaction.showModal(modal);
}

function row(id, label, placeholder, style, required) {
  return new ActionRowBuilder().addComponents(
    new TextInputBuilder().setCustomId(id).setLabel(label).setPlaceholder(placeholder).setStyle(style).setRequired(required)
  );
}

/* ------------------------------------------- add: step-2 bridge card */

/**
 * Discord does NOT allow showing a modal in response to a modal submit
 * (discord.js excludes showModal from ModalSubmitInteraction), so step 2 is
 * opened from a button instead: modal s1 → ephemeral "Continue" card →
 * button opens modal s2.
 */
async function askStep2(interaction, draft) {
  drafts.set(interaction.user.id, draft);

  const embed = baseEmbed('Products')
    .setTitle(`${EMOJIS.gems} ADD PRODUCT — STEP 2/2`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.tick} **${draft.name}** · ${draft.category}\n` +
        `${EMOJIS.legend} Step 1 saved — now enter **prices & starting stock**.\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.standard} Click **Continue** to open the final prompt (10-minute session).`
    );

  return respond(interaction, {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('product:add:next')
          .setLabel('Continue — Prices & Stock')
          .setStyle(ButtonStyle.Success)
          .setEmoji(EMOJIS.gems)
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

/** Opens step-2 modal from the Continue button (ButtonInteraction.showModal exists). */
async function handleButton(interaction) {
  if (interaction.customId !== 'product:add:next') {
    throw new Error(`Unknown product button: ${interaction.customId}`);
  }
  const draft = drafts.get(interaction.user.id);
  if (!draft) {
    return respond(interaction, {
      embeds: [errorEmbed('Products', 'Session Expired', 'Run `/product add` again.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  const modal = new ModalBuilder()
    .setCustomId('product:add:s2')
    .setTitle('Add Product (2/2)')
    .addComponents(
      row('priceINR', 'Price (INR)', 'e.g. 199', TextInputStyle.Short, true),
      row('priceUSD', 'Price (USD)', 'e.g. 2.49', TextInputStyle.Short, true),
      row('stock', 'Starting Stock', 'e.g. 10 — or type "unlimited"', TextInputStyle.Short, true)
    );
  await interaction.showModal(modal);
}

/* -------------------------------------------------------- modal router */

async function handleModal(interaction) {
  const step = interaction.customId.split(':')[2];

  if (step === 's1') {
    const draft = {
      name: interaction.fields.getTextInputValue('name').trim(),
      nickname: interaction.fields.getTextInputValue('nickname').trim(),
      category: interaction.fields.getTextInputValue('category').trim(),
      banner: interaction.fields.getTextInputValue('banner').trim(),
    };
    if (!draft.name || !draft.nickname || !draft.category) {
      return respond(interaction, {
        embeds: [errorEmbed('Products', 'Missing Fields', 'Name, nickname and category are required.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    return askStep2(interaction, draft);
  }

  if (step === 's2') {
    const draft = drafts.get(interaction.user.id);
    if (!draft) {
      return respond(interaction, {
        embeds: [errorEmbed('Products', 'Session Expired', 'Run `/product add` again.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    drafts.delete(interaction.user.id);

    const priceINR = Number(interaction.fields.getTextInputValue('priceINR'));
    const priceUSD = Number(interaction.fields.getTextInputValue('priceUSD'));
    const stockRaw = interaction.fields.getTextInputValue('stock').trim();
    const unlimited = /^(unlimited|inf|infinity|∞)$/i.test(stockRaw);
    const stock = unlimited ? 0 : Number.parseInt(stockRaw, 10);

    if (!isNumber(priceINR) || priceINR < 0 || !isNumber(priceUSD) || priceUSD < 0 || (!unlimited && (!Number.isInteger(stock) || stock < 0))) {
      return respond(interaction, {
        embeds: [errorEmbed('Products', 'Invalid Numbers', 'Prices must be ≥ 0 and stock must be a whole number ≥ 0 (or type "unlimited").')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const id = `P${db.nextProductId()}`;
    const product = {
      id,
      name: draft.name.slice(0, 100),
      nickname: draft.nickname.slice(0, 60),
      category: draft.category.slice(0, 50),
      banner: /^https?:\/\//i.test(draft.banner) ? draft.banner : '',
      priceINR: Math.round(priceINR * 100) / 100,
      priceUSD: Math.round(priceUSD * 100) / 100,
      stock,
      ...(unlimited ? { unlimited: true } : {}),
      createdAt: Date.now(),
      createdBy: interaction.user.id,
    };

    db.products.update((doc) => {
      doc.products.push(product);
    });
    logger.info(`Product added: ${id} ${product.name} (stock ${unlimited ? 'unlimited' : stock})`);

    if (stock > 0) await notifyRestock(interaction.guild, product, stock);

    return respond(interaction, {
      embeds: [
        successEmbed(
          'Products',
          'Product Added',
          `${DIVIDER}\n**ID:** \`${id}\`\n**Name:** ${product.name}\n**Nickname:** ${product.nickname}\n**Category:** ${product.category}\n**Price:** ₹${product.priceINR} / $${product.priceUSD}\n**Stock:** ${product.unlimited ? '∞ (unlimited)' : product.stock}`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  throw new Error(`Unknown product modal: ${interaction.customId}`);
}

/* --------------------------------------------------------- subcommands */

async function addStock(interaction, id, qty) {
  const product = findProduct(id);
  if (!product) {
    return respond(interaction, {
      embeds: [errorEmbed('Products', 'Not Found', `No product with ID \`${id}\`.`)],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (!Number.isInteger(qty) || qty <= 0) {
    return respond(interaction, {
      embeds: [errorEmbed('Products', 'Invalid Quantity', 'Stock amount must be a positive whole number.')],
      flags: MessageFlags.Ephemeral,
    });
  }
  if (product.unlimited) {
    return respond(interaction, {
      embeds: [
        successEmbed('Products', 'Unlimited Product', `**${product.name}** has **unlimited** stock — nothing to add.`),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  const updated = db.products.update((doc) => {
    const p = doc.products.find((x) => x.id === product.id);
    p.stock += qty;
    return p;
  });

  logger.info(`Stock added: ${product.id} +${qty} → ${updated.stock}`);
  await notifyRestock(interaction.guild, updated, qty);

  return respond(
    interaction,
    box('Products')
      .withoutAccent()
      .heading(`${EMOJIS.check} Stock Updated`)
      .rule()
      .text(
        `**${updated.name}** (+${qty})\n` +
          `Total available: **${updated.stock}**\n` +
          `Restock alert sent${db.config.load().restockChannel ? ' to the restock channel' : ' (no restock channel set — `/restock set`)'}.`
      )
      .payload({ flags: MessageFlags.Ephemeral })
  );
}

async function listProducts(interaction) {
  const products = db.products.load().products;
  if (!products.length) {
    return respond(interaction, {
      embeds: [
        baseEmbed('Products')
          .setTitle(`${EMOJIS.gems} PRODUCT CATALOGUE`)
          .setDescription(`${DIVIDER}\n_${EMOJIS.caution} No products yet — use \`/product add\`._`),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  const embed = baseEmbed('Products').setTitle(`${EMOJIS.gems} PRODUCT CATALOGUE — ${products.length}`);
  const lines = products.map(
    (p) =>
      `▸ \`${p.id}\` **${p.name}** — ${p.category} — ₹${p.priceINR}/$${p.priceUSD} — stock \`${p.unlimited ? '∞' : p.stock}\``
  );

  // Chunk into ≤25 field-sized description blocks (max ~3500 chars per embed).
  const chunks = [];
  let current = '';
  for (const line of lines) {
    if ((current + line).length > 3500) {
      chunks.push(current);
      current = '';
    }
    current += `${line}\n`;
  }
  if (current) chunks.push(current);

  embed.setDescription(chunks[0]);
  for (let i = 1; i < Math.min(chunks.length, 3); i++) {
    embed.addFields({ name: `Page ${i + 1}`, value: chunks[i].slice(0, 1024) });
  }

  return respond(interaction, { embeds: [embed], flags: MessageFlags.Ephemeral });
}

async function removeProduct(interaction, id) {
  const product = findProduct(id);
  if (!product) {
    return respond(interaction, {
      embeds: [errorEmbed('Products', 'Not Found', `No product with ID \`${id}\`.`)],
      flags: MessageFlags.Ephemeral,
    });
  }
  db.products.update((doc) => {
    doc.products = doc.products.filter((p) => p.id !== product.id);
  });
  logger.info(`Product removed: ${product.id} ${product.name}`);
  return respond(interaction, {
    embeds: [successEmbed('Products', 'Product Removed', `**${product.name}** (\`${product.id}\`) has been removed.`)],
    flags: MessageFlags.Ephemeral,
  });
}

/* ------------------------------------------------------------- execute */

module.exports = {
  category: 'Admin',
  aliases: ['product', 'prod'],

  data: new SlashCommandBuilder()
    .setName('product')
    .setDescription('Manage the product catalogue')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) => sub.setName('add').setDescription('Add a product (guided prompts)'))
    .addSubcommand((sub) =>
      sub
        .setName('stock')
        .setDescription('Add stock to a product (triggers restock alert)')
        .addStringOption((o) => o.setName('id').setDescription('Product ID (e.g. P1)').setRequired(true))
        .addIntegerOption((o) => o.setName('qty').setDescription('Amount to add').setRequired(true).setMinValue(1))
    )
    .addSubcommand((sub) => sub.setName('list').setDescription('List all products'))
    .addSubcommand((sub) =>
      sub
        .setName('remove')
        .setDescription('Remove a product')
        .addStringOption((o) => o.setName('id').setDescription('Product ID').setRequired(true))
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'add') return askStep1(interaction);
    if (sub === 'stock') return addStock(interaction, interaction.options.getString('id'), interaction.options.getInteger('qty'));
    if (sub === 'list') return listProducts(interaction);
    if (sub === 'remove') return removeProduct(interaction, interaction.options.getString('id'));
  },

  handleModal,
  handleButton,

  /* --------------------------------------------------- prefix commands */

  async messageExecute(message, args) {
    const sub = (args[0] || 'list').toLowerCase();

    if (sub === 'add') {
      return respond(message, {
        embeds: [baseEmbed('Products').setDescription('Use the slash command **`/product add`** — it opens guided prompts.')],
      });
    }
    if (sub === 'list') return listProducts({ ...wrap(message), reply: (p) => respond(message, p) });
    if (sub === 'stock') {
      if (!(await ensureAdmin(message))) return;
      const [, id, qtyRaw] = args;
      if (!id || !qtyRaw) return respond(message, { embeds: [errorEmbed('Products', 'Usage', '`!product stock <id> <qty>`')] });
      return addStock(wrap(message), id, Number.parseInt(qtyRaw, 10));
    }
    if (sub === 'remove') {
      if (!(await ensureAdmin(message))) return;
      const [, id] = args;
      if (!id) return respond(message, { embeds: [errorEmbed('Products', 'Usage', '`!product remove <id>`')] });
      return removeProduct(wrap(message), id);
    }
    return respond(message, { embeds: [errorEmbed('Products', 'Unknown', 'Usage: `!product <add|stock|list|remove>`')] });
  },
};

/**
 * Minimal interaction-like wrapper so prefix commands can reuse the same
 * handlers written for slash interactions.
 */
function wrap(message) {
  return {
    guild: message.guild,
    channel: message.channel,
    user: message.author,
    member: message.member,
    client: message.client,
    commandName: 'product',
    // Strip interaction-only options — plain messages can't be ephemeral.
    reply: (payload) => {
      const { flags, ephemeral, ...rest } = payload || {};
      return respond(message, rest);
    },
  };
}
