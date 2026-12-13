'use strict';

/**
 * Interactive EPHEMERAL embed/announce builder panel (image-40 style).
 *
 * Buttons: Title · Description · Color / Image · Thumbnail · JSON / Save · Exit.
 * Every input opens a modal; Save posts the finished embed to the channel
 * where the command was run. 10-minute session timeout.
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
} = require('discord.js');
const { respond, box, boxify } = require('../utils/box');

const { baseEmbed, errorEmbed, colors, DIVIDER } = require('../utils/embeds');
const { EMOJIS } = require('../utils/emojis');
const logger = require('../utils/logger');

const SESSION_TTL = 10 * 60 * 1000; // 10 minutes

/** userId -> { type, data, channelId, expired, timer } */
const sessions = new Map();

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

function getSession(userId, type, channelId) {
  let s = sessions.get(userId);
  if (s && !s.expired && s.type === type) return s;
  if (s?.timer) clearTimeout(s.timer);
  s = {
    type,
    data: defaultData(type),
    channelId,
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

function parseColor(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value; // built-in defaults
  if (!value || typeof value !== 'string') return null;
  const v = value.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(v)) return parseInt(v, 16);
  if (/^\d+$/.test(v)) return Number(v);
  return null;
}

/**
 * Resolve `:name:` shortcodes -> real emojis so server/bot custom emojis typed
 * in modals actually render in the embed. Existing <a?:name:id> tags are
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
        `${EMOJIS.caution} Visible **only to you** until you press **Save** (10 minute session).\n**Emojis:** type :name: for server/bot emojis — or just 😀`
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
  const session = getSession(interaction.user.id, type, interaction.channelId);
  return respond(interaction, {
    ...panelPayload(session),
    flags: MessageFlags.Ephemeral,
  });
}

/* ------------------------------------------------------------- modals */

const FIELD_META = {
  title: { label: 'Embed Title', placeholder: 'e.g. 🔥 Flash Sale — emojis: :gift:', short: true, max: 256 },
  description: { label: 'Embed Description', placeholder: 'Text… — server emojis: :name: (or just 😀)', short: false, max: 4096 },
  color: { label: 'Embed Color (hex)', placeholder: 'e.g. #f1c40f', short: true, max: 7 },
  image: { label: 'Image URL', placeholder: 'https://…', short: true, max: 512 },
  thumbnail: { label: 'Thumbnail URL', placeholder: 'https://…', short: true, max: 512 },
  footer: { label: 'Footer Text', placeholder: 'Nexcord • System', short: true, max: 2048 },
};

async function askField(interaction, field) {
  const meta = FIELD_META[field];
  if (!meta) throw new Error(`Unknown builder field: ${field}`);
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);

  const current = String(session.data[field] || '');
  const modal = new ModalBuilder()
    .setCustomId(`builder:field:${field}`)
    .setTitle(`Set ${field}`.slice(0, 45))
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('value')
          .setLabel(meta.label)
          .setPlaceholder(meta.placeholder)
          .setStyle(meta.short ? TextInputStyle.Short : TextInputStyle.Paragraph)
          .setRequired(false)
          .setValue(current.slice(0, meta.max > 512 ? 512 : meta.max))
      )
    );
  await interaction.showModal(modal);
}

function replyExpired(interaction) {
  return respond(interaction, {
    embeds: [errorEmbed('Builder', 'Session Expired', 'Your 10-minute session ended. Run `/embed` or `/announce` again.')],
    flags: MessageFlags.Ephemeral,
  });
}

/* -------------------------------------------------------- panel reply */

/** Update the panel in place (component/modal origin) or fall back to a reply. */
async function refreshPanel(interaction, session, note) {
  // The panel message is a V2 container — updates must be containers too.
  const payload = boxify(panelPayload(session, note));
  delete payload.flags; // message is already V2; flags are not editable
  if (interaction.message) {
    try {
      return await interaction.update(payload);
    } catch (err) {
      logger.warn(`Builder panel update failed: ${err.message}`);
    }
  }
  return respond(interaction, { ...panelPayload(session, note), flags: MessageFlags.Ephemeral });
}

/* ------------------------------------------------------- router: buttons */

async function handleButton(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[1];
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);

  if (action === 'edit') return askField(interaction, parts[2]);

  if (action === 'json') {
    const current = JSON.stringify(
      {
        title: session.data.title || undefined,
        description: session.data.description || undefined,
        image: session.data.image || undefined,
        thumbnail: session.data.thumbnail || undefined,
      },
      null,
      2
    );
    const modal = new ModalBuilder()
      .setCustomId('builder:json')
      .setTitle('Paste Embed JSON')
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('value')
            .setLabel('Embed JSON (title, description, color…)')
            .setPlaceholder('{"title": "Hey", "description": "Hello", "color": "#f1c40f"}')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setValue(current.slice(0, 4000))
        )
      );
    return interaction.showModal(modal);
  }

  if (action === 'buttons') {
    const current = (session.data.buttons || []).map((b) => `${b.label} | ${b.url}`).join('\n');
    const modal = new ModalBuilder()
      .setCustomId('builder:buttons')
      .setTitle('Set Link Buttons')
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('value')
            .setLabel('One per line: Label | URL (max 5)')
            .setPlaceholder('Site | discord.gg/yourserver\nRules | https://…')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(false)
            .setValue(current.slice(0, 4000))
        )
      );
    return interaction.showModal(modal);
  }

  if (action === 'save') {
    if (!session.data.title && !session.data.description) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Nothing to Send', 'Set at least a **Title** or **Description** first.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (session.data.color && !parseColor(session.data.color)) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Invalid Color', 'Use a hex color like `#f1c40f`.')],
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

/* -------------------------------------------------------- router: modals */

async function handleModal(interaction) {
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);

  const parts = interaction.customId.split(':');

  if (parts[1] === 'json') {
    const raw = interaction.fields.getTextInputValue('value');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Invalid JSON', `Could not parse: ${err.message.slice(0, 180)}`)],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Invalid JSON', 'Paste an object like `{"title": "Hey"}`.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    if (parsed.title !== undefined) session.data.title = String(parsed.title).slice(0, 256);
    if (parsed.description !== undefined) session.data.description = String(parsed.description).slice(0, 4096);
    if (parsed.color !== undefined && parsed.color !== null && parsed.color !== '') {
      if (!parseColor(parsed.color)) {
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Invalid Color', 'Use a hex color like `#f1c40f`.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      session.data.color = parsed.color;
    }
    for (const key of ['image', 'thumbnail']) {
      if (parsed[key] !== undefined) {
        const v = String(parsed[key] || '');
        if (v && !/^https?:\/\//i.test(v)) {
          return respond(interaction, {
            embeds: [errorEmbed('Builder', 'Invalid URL', `\`${key}\` must start with http(s)://.`)],
            flags: MessageFlags.Ephemeral,
          });
        }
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
        if (!/^https?:\/\/\S+$/i.test(url)) {
          return respond(interaction, {
            embeds: [errorEmbed('Builder', 'Invalid Button URL', `Invalid link for **${b.label}** in JSON.`)],
            flags: MessageFlags.Ephemeral,
          });
        }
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
    return refreshPanel(interaction, session, '📋 JSON applied.');
  }

  if (parts[1] === 'buttons') {
    const raw = interaction.fields.getTextInputValue('value') || '';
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
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Invalid Button URL', `Enter a valid link for **${label}** — e.g. \`discord.gg/xyz\`.`)],
          flags: MessageFlags.Ephemeral,
        });
      }
      buttons.push({ label: label.slice(0, 80), url });
      if (buttons.length > 5) {
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Too Many Buttons', 'Maximum **5** buttons (Discord limit).')],
          flags: MessageFlags.Ephemeral,
        });
      }
    }
    session.data.buttons = buttons;
    return refreshPanel(interaction, session, `🔗 **${buttons.length}** link button(s) set.`);
  }

  if (parts[1] === 'field') {
    const field = parts[2];
    const value = interaction.fields.getTextInputValue('value');
    if (field === 'color') {
      if (value && !parseColor(value)) {
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Invalid Color', 'Use a hex color like `#f1c40f`.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      if (value) session.data.color = value;
    } else if (field === 'image' || field === 'thumbnail') {
      if (value && !/^https?:\/\//i.test(value)) {
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Invalid URL', 'Must start with `http://` or `https://`.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      session.data[field] = value;
    } else {
      session.data[field] = value;
    }
    return refreshPanel(interaction, session, `✏️ **${field}** updated.`);
  }

  throw new Error(`Unknown builder modal: ${interaction.customId}`);
}

module.exports = { open, handleButton, handleModal };
