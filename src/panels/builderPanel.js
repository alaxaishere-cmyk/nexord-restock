'use strict';

/**
 * Interactive EPHEMERAL embed/announce builder with CHAT INPUT (image-46).
 *
 * Buttons: Title · Description · Color / Image · Thumbnail · Footer /
 * Buttons · JSON / Save · Exit. Clicking an input button makes the bot say
 * "Enter <field> in the chat within next 10 minutes." — the next message the
 * user types in that channel becomes the value (captured, removed from chat,
 * prompt confirms, panel refreshes in place). 10-minute session timeout.
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} = require('discord.js');
const { respond, box, boxify } = require('../utils/box');

const { baseEmbed, errorEmbed, colors, DIVIDER } = require('../utils/embeds');
const { EMOJIS } = require('../utils/emojis');
const logger = require('../utils/logger');

const SESSION_TTL = 10 * 60 * 1000; // 10 minutes

/** userId -> { type, data, channelId, pending, prompt, panel, expired, timer } */
const sessions = new Map();

const FIELD_LABEL = {
  title: 'Title',
  description: 'Description',
  color: 'Color',
  image: 'Image',
  thumbnail: 'Thumbnail',
  footer: 'Footer',
  buttons: 'Buttons',
  json: 'JSON',
};

/* ------------------------------------------------------------ session */

function defaultData(type) {
  return {
    title: '',
    description: '',
    color: type === 'announce' ? colors.error : colors.gold,
    image: '',
    thumbnail: '',
    footer: type === 'announce' ? 'Nexcord • Announcement' : 'Nexcord • Embed',
    timestamp: false,
    fields: [], // { name, value, inline }
    buttons: [], // { label, url } — link buttons under the embed
  };
}

function expire(session) {
  session.expired = true;
}

/**
 * Channel id of an interaction from EVERY available source.
 * discord.js only reads the payload's optional `channel` object
 * (`data.channel?.id ?? null`) — when Discord omits it, `interaction.channelId`
 * is null and everything keyed on it silently breaks (image-47 bug: chat input
 * never matched the session channel). Component interactions always carry the
 * source message, whose `channel_id` is guaranteed.
 */
function channelIdOf(interaction) {
  return (
    interaction.message?.channelId || // panel message (components) — guaranteed
    interaction.channelId || // discord.js: payload.channel?.id
    interaction.channel?.id ||
    null
  );
}

function getSession(userId, type, channelId) {
  let s = sessions.get(userId);
  if (s && !s.expired && s.type === type) return s;
  if (s?.timer) clearTimeout(s.timer);
  s = {
    type,
    data: defaultData(type),
    channelId,
    pending: null, // field awaiting chat input
    prompt: null, // the ephemeral "Enter …" message (editable)
    panel: null, // the panel message (refreshed in place)
    expired: false,
    timer: setTimeout(() => expire(s), SESSION_TTL),
  };
  s.timer.unref?.();
  sessions.set(userId, s);
  return s;
}

function requireSession(interaction) {
  const s = sessions.get(interaction.user.id);
  if (!s || s.expired) return null;
  return s;
}

function endSession(interaction) {
  const s = sessions.get(interaction.user.id);
  if (s) {
    if (s.timer) clearTimeout(s.timer);
    sessions.delete(interaction.user.id);
  }
  return s;
}

/* ------------------------------------------------------- embed builder */

const COLOR_NAMES = {
  red: 0xed4245,
  blue: 0x5865f2,
  green: 0x57f287,
  gold: 0xf1c40f,
  yellow: 0xfee75c,
  purple: 0x9b59b6,
  orange: 0xe67e22,
  pink: 0xeb459e,
  white: 0xffffff,
  black: 0x2b2d31,
  blurple: 0x5865f2,
  grey: 0x80848e,
  gray: 0x80848e,
};

function parseColor(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value; // built-in defaults
  if (!value || typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  if (COLOR_NAMES[v]) return COLOR_NAMES[v];
  const h = v.replace(/^#/, '');
  if (/^[0-9a-f]{6}$/.test(h)) return parseInt(h, 16);
  if (/^\d+$/.test(v)) return Number(v);
  return null;
}

/**
 * Resolve `:name:` shortcodes -> real emojis so server/bot custom emojis typed
 * in chat actually render in the embed. Existing <a?:name:id> tags are
 * protected from double-wrapping; unknown shortcodes pass through untouched.
 */
function resolveEmojis(text, guild) {
  if (!text || typeof text !== 'string') return text;
  const protectedTags = [];
  let out = text.replace(/<a?:[a-z0-9_]+:\d+>/gi, (m) => {
    protectedTags.push(m);
    return '\u0000' + (protectedTags.length - 1) + '\u0000';
  });
  out = out.replace(/:([a-z0-9_]+):/gi, (match, name) => {
    const lower = name.toLowerCase();
    // 1) the server's own custom emojis ("server ke emojis")
    const found =
      guild && guild.emojis && guild.emojis.cache
        ? guild.emojis.cache.find((e) => e && e.name && e.name.toLowerCase() === lower)
        : null;
    if (found) return '<' + (found.animated ? 'a' : '') + ':' + found.name + ':' + found.id + '>';
    // 2) the bot's curated emoji map (custom tags or unicode fallbacks)
    const mapped = EMOJIS[lower];
    if (mapped) return String(mapped);
    return match;
  });
  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => protectedTags[Number(i)]);
  return out;
}

function buildEmbed(data, guild) {
  const resolved = (v) => resolveEmojis(String(v == null ? '' : v), guild);
  const embed = new EmbedBuilder().setColor(parseColor(data.color) ?? colors.gold);
  if (data.title) embed.setTitle(resolved(data.title).slice(0, 256));
  if (data.description) embed.setDescription(resolved(data.description).slice(0, 4096));
  if (data.image && /^https?:\/\//i.test(data.image)) embed.setImage(data.image);
  if (data.thumbnail && /^https?:\/\//i.test(data.thumbnail)) embed.setThumbnail(data.thumbnail);
  if (data.footer) embed.setFooter({ text: resolved(data.footer).slice(0, 2048) });
  if (data.timestamp) embed.setTimestamp();
  for (const f of data.fields.slice(0, 25)) {
    embed.addFields({
      name: resolved(f.name).slice(0, 256),
      value: resolved(f.value).slice(0, 1024),
      inline: Boolean(f.inline),
    });
  }
  return embed;
}

/** Link buttons for the saved embed (URL buttons must use Link style). */
function buildLinkRows(buttons) {
  const rows = [];
  for (let i = 0; i < Math.min(buttons.length, 5); i += 5) {
    const row = new ActionRowBuilder();
    for (const b of buttons.slice(i, i + 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setLabel(String(b.label).slice(0, 80))
          .setURL(b.url)
          .setStyle(ButtonStyle.Link)
      );
    }
    rows.push(row);
  }
  return rows;
}

/* ----------------------------------------------------------- UI panel */

function statusLine(data) {
  const on = (b) => (b ? '✅' : '▫️');
  const short = (v, n = 40) => (v ? ` — ${String(v).slice(0, n)}${String(v).length > n ? '…' : ''}` : '');
  return (
    `${DIVIDER}\n` +
    `${on(Boolean(data.title))} Title${short(data.title)}\n` +
    `${on(Boolean(data.description))} Description${short(data.description, 60)}\n` +
    `${on(Boolean(data.color))} Color  ${on(Boolean(data.image))} Image  ${on(Boolean(data.thumbnail))} Thumbnail\n` +
    `${on(Boolean(data.footer))} Footer${short(data.footer, 30)}  ${on(Boolean(data.buttons && data.buttons.length))} Buttons **${(data.buttons || []).length}**`
  );
}

function btn(customId, label, style, emoji) {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
  if (emoji) b.setEmoji(emoji);
  return b;
}

function panelComponents() {
  const row1 = new ActionRowBuilder().addComponents(
    btn('builder:edit:title', 'Title', ButtonStyle.Primary),
    btn('builder:edit:description', 'Description', ButtonStyle.Primary),
    btn('builder:edit:color', 'Color', ButtonStyle.Primary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    btn('builder:edit:image', 'Image', ButtonStyle.Secondary),
    btn('builder:edit:thumbnail', 'Thumbnail', ButtonStyle.Secondary),
    btn('builder:edit:footer', 'Footer', ButtonStyle.Secondary)
  );
  const row3 = new ActionRowBuilder().addComponents(
    btn('builder:buttons', 'Buttons', ButtonStyle.Secondary),
    btn('builder:json', 'JSON', ButtonStyle.Success)
  );
  const row4 = new ActionRowBuilder().addComponents(
    btn('builder:save', 'Save', ButtonStyle.Success, EMOJIS.check),
    btn('builder:exit', 'Exit', ButtonStyle.Danger, EMOJIS.caution)
  );
  return [row1, row2, row3, row4];
}

function welcomeEmbed(type) {
  const emoji = type === 'announce' ? EMOJIS.boost : EMOJIS.shine;
  return baseEmbed(type === 'announce' ? 'Announcement' : 'Embed Builder')
    .setTitle(`${emoji} ${type === 'announce' ? 'ANNOUNCEMENT' : 'EMBED'} BUILDER`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.tick} Use the buttons below to add fields.\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.gems} **Title · Description · Color · Image · Thumbnail · Footer · Buttons · JSON**\n` +
        `${EMOJIS.chat} **How:** click a button → type your answer in the chat (10 min).\n` +
        `${EMOJIS.gift} **Emojis:** type \`:name:\` for server/bot emojis — or just 😀\n` +
        `${EMOJIS.caution} Visible **only to you** until you press **Save**.`
    );
}

function panelPayload(session, note) {
  const status = baseEmbed('Builder').setDescription(
    note ? `${note}\n${statusLine(session.data)}` : statusLine(session.data)
  );
  return {
    embeds: [welcomeEmbed(session.type), status],
    components: panelComponents(),
  };
}

async function open(interaction, type) {
  const session = getSession(interaction.user.id, type, channelIdOf(interaction));
  session.pending = null; // a fresh open restarts the flow
  const result = await respond(interaction, {
    ...panelPayload(session),
    flags: MessageFlags.Ephemeral,
  });
  session.panel = await interaction.fetchReply().catch(() => null);
  return result;
}

function replyExpired(interaction) {
  return respond(interaction, {
    embeds: [errorEmbed('Builder', 'Session Expired', 'Your 10-minute session ended. Run `/embed` or `/announce` again.')],
    flags: MessageFlags.Ephemeral,
  });
}

/* -------------------------------------------------- chat input (value) */

/** Validate + apply a typed value. Returns an error string, or null on success. */
function applyValue(session, field, value) {
  const raw = String(value == null ? '' : value);

  if (field === 'color') {
    if (raw && !parseColor(raw)) {
      return 'Use a color name (`blue`, `red`, `gold`…) or a hex like `#f1c40f`.';
    }
    if (raw) session.data.color = raw;
    return null;
  }

  if (field === 'image' || field === 'thumbnail') {
    const v = raw.trim();
    if (v && !/^https?:\/\//i.test(v)) {
      return 'URL must start with `http://` or `https://` (or just attach the image).';
    }
    session.data[field] = v;
    return null;
  }

  if (field === 'buttons') {
    const buttons = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [label, urlRaw] = trimmed.split('|').map((s) => (s ?? '').trim());
      if (!label || !urlRaw) continue;
      let url = urlRaw;
      if (!/^https?:\/\//i.test(url) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(url)) {
        url = `https://${url}`;
      }
      if (!/^https?:\/\/\S+$/i.test(url)) {
        return `Enter a valid link for **${label}** — e.g. \`discord.gg/xyz\`.`;
      }
      buttons.push({ label: label.slice(0, 80), url });
      if (buttons.length > 5) return 'Maximum **5** buttons (Discord limit).';
    }
    session.data.buttons = buttons;
    return null;
  }

  if (field === 'json') {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return `Could not parse JSON: ${err.message.slice(0, 160)}`;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'Paste an object like `{"title": "Hey"}`.';
    }
    if (parsed.title !== undefined) session.data.title = String(parsed.title).slice(0, 256);
    if (parsed.description !== undefined) session.data.description = String(parsed.description).slice(0, 4096);
    if (parsed.color !== undefined && parsed.color !== null && parsed.color !== '') {
      if (!parseColor(parsed.color)) return 'Use a color name or a hex like `#f1c40f`.';
      session.data.color = parsed.color;
    }
    for (const key of ['image', 'thumbnail']) {
      if (parsed[key] !== undefined) {
        const v = String(parsed[key] || '');
        if (v && !/^https?:\/\//i.test(v)) return `\`${key}\` must start with http(s)://.`;
        session.data[key] = v;
      }
    }
    if (parsed.footer !== undefined) session.data.footer = String(parsed.footer).slice(0, 2048);
    if (Array.isArray(parsed.buttons)) {
      const cleaned = [];
      for (const b of parsed.buttons.slice(0, 5)) {
        if (!b || !b.label || !b.url) continue;
        let url = String(b.url);
        if (!/^https?:\/\//i.test(url) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(url)) {
          url = `https://${url}`;
        }
        if (!/^https?:\/\/\S+$/i.test(url)) return `Invalid link for **${b.label}** in JSON.`;
        cleaned.push({ label: String(b.label).slice(0, 80), url });
      }
      session.data.buttons = cleaned;
    }
    if (Array.isArray(parsed.fields)) {
      session.data.fields = parsed.fields
        .filter((f) => f && f.name && f.value)
        .slice(0, 25)
        .map((f) => ({
          name: String(f.name).slice(0, 256),
          value: String(f.value).slice(0, 1024),
          inline: Boolean(f.inline),
        }));
    }
    return null;
  }

  // title / description / footer — plain text
  const max = field === 'description' ? 4096 : field === 'footer' ? 2048 : 256;
  session.data[field] = raw.slice(0, max);
  return null;
}

/* ------------------------------------------------ prompt / panel edit */

async function safeEdit(msg, content) {
  if (!msg || typeof msg.edit !== 'function') return;
  try {
    await msg.edit({ content });
  } catch (err) {
    logger.warn(`Builder message edit failed: ${err.message}`);
  }
}

async function refreshPanelMessage(session, note) {
  if (!session.panel || typeof session.panel.edit !== 'function') return;
  try {
    const payload = boxify(panelPayload(session, note));
    delete payload.flags; // already-V2 message: flags are not editable
    await session.panel.edit(payload);
  } catch (err) {
    logger.warn(`Builder panel refresh failed: ${err.message}`);
  }
}

async function deleteQuiet(message) {
  try {
    await message.delete();
  } catch {
    /* no ManageMessages — input message just stays */
  }
}

/** Button click → ephemeral "Enter <field> in the chat…" prompt (image-46). */
async function promptFor(interaction, session, field) {
  session.pending = field;
  const label = FIELD_LABEL[field] || field;
  await respond(interaction, {
    content: `⌨️ Enter ${label.toLowerCase()} in the chat within next 10 minutes.`,
    flags: MessageFlags.Ephemeral,
  });
  session.prompt = await interaction.fetchReply().catch(() => null);
}

/* ------------------------------------------------------- router: buttons */

async function handleButton(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[1];
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);
  // Repair a null session channel from the panel message (guaranteed id).
  if (!session.channelId) session.channelId = channelIdOf(interaction);

  if (action === 'edit') return promptFor(interaction, session, parts[2]);
  if (action === 'json') return promptFor(interaction, session, 'json');
  if (action === 'buttons') return promptFor(interaction, session, 'buttons');

  if (action === 'save') {
    if (!session.data.title && !session.data.description) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Nothing to Send', 'Set at least a **Title** or **Description** first.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (session.data.color && !parseColor(session.data.color)) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Invalid Color', 'Use a color name (`blue`) or hex like `#f1c40f`.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    const channel =
      interaction.guild?.channels?.cache?.get(session.channelId) ||
      (await interaction.guild?.channels?.fetch(session.channelId).catch(() => null));
    if (!channel || typeof channel.send !== 'function') {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Channel Missing', 'I can no longer send to that channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    const outgoing = { embeds: [buildEmbed(session.data, interaction.guild)] };
    if (session.data.buttons && session.data.buttons.length) {
      outgoing.components = buildLinkRows(session.data.buttons);
    }
    try {
      await channel.send(outgoing);
    } catch (err) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Send Failed', err.message.slice(0, 300))],
        flags: MessageFlags.Ephemeral,
      });
    }
    endSession(interaction);
    const done = box('Embed')
      .heading(`${EMOJIS.check} Sent`)
      .rule()
      .text(`Your embed was posted in <#${channel.id}>.`)
      .payload();
    delete done.flags;
    try {
      return await interaction.update(done);
    } catch {
      return respond(interaction, { ...done, flags: MessageFlags.Ephemeral });
    }
  }

  if (action === 'exit') {
    endSession(interaction);
    try {
      return await interaction.deleteReply();
    } catch {
      return respond(interaction, {
        embeds: [baseEmbed('Builder').setTitle('👋 Builder closed.')],
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  throw new Error(`Unknown builder action: ${action}`);
}

/* --------------------------------------------- router: chat capture */

/**
 * Capture the user's next chat message as a pending field value.
 * Returns true when the message was consumed (caller should stop routing).
 */
async function handleChatInput(message) {
  try {
    if (!message || !message.author || message.author.bot) return false;
    const session = sessions.get(message.author.id);
    if (!session || session.expired || !session.pending) return false;
    // Same-channel gate — but never block when the stored id is unknown/null
    // (null `interaction.channelId` payloads); self-repair from the message.
    if (!session.channelId) session.channelId = message.channelId;
    else if (message.channelId !== session.channelId) return false;

    const content = String(message.content || '').trim();
    // Never swallow commands.
    const prefix = process.env.PREFIX || '!';
    if (content.startsWith(prefix) || content.startsWith('.')) return false;

    const field = session.pending;
    const label = FIELD_LABEL[field] || field;

    // Image/thumbnail: a pasted attachment wins; otherwise use typed text.
    let value = message.content || '';
    if ((field === 'image' || field === 'thumbnail') && message.attachments && message.attachments.size) {
      const att = message.attachments.first();
      if (att && att.url) value = att.url;
    }
    if (!String(value).trim()) return false;

    const error = applyValue(session, field, value);
    if (error) {
      await safeEdit(session.prompt, `⚠️ ${error}\nEnter ${label.toLowerCase()} again within next 10 minutes.`);
      await deleteQuiet(message);
      return true;
    }

    session.pending = null;
    await deleteQuiet(message);
    await safeEdit(session.prompt, `✅ **${label}** saved — click another button or **Save**.`);
    await refreshPanelMessage(session, `✏️ **${label}** updated.`);
    return true;
  } catch (err) {
    logger.warn(`Builder chat input failed: ${err.message}`);
    return false;
  }
}

/** Legacy modal route — the builder is chat-input only now. */
async function handleModal(interaction) {
  return respond(interaction, {
    embeds: [
      errorEmbed(
        'Builder',
        'Panel Updated',
        'This builder now uses chat input — click the button and type your answer in the chat.'
      ),
    ],
    flags: MessageFlags.Ephemeral,
  });
}

module.exports = { open, handleButton, handleModal, handleChatInput };
