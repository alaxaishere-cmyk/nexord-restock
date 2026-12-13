'use strict';

/**
 * Interactive EPHEMERAL embed/announce builder panel.
 *
 * Buttons: Title, Description, Color, Image, Thumbnail, Footer, Timestamp,
 * Fields, Buttons, @everyone / @here toggles, Preview and Send.
 * Every manual input is collected through modals with a 10-minute timeout.
 */

const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle, MessageFlags } = require('discord.js');
const { respond } = require('../utils/box');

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
    buttons: [], // { label, url, style }
    everyone: type === 'announce',
    here: false,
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

function buildEmbed(data) {
  const embed = new EmbedBuilder().setColor(parseColor(data.color) ?? colors.gold);
  if (data.title) embed.setTitle(data.title.slice(0, 256));
  if (data.description) embed.setDescription(data.description.slice(0, 4096));
  if (data.image && /^https?:\/\//i.test(data.image)) embed.setImage(data.image);
  if (data.thumbnail && /^https?:\/\//i.test(data.thumbnail)) embed.setThumbnail(data.thumbnail);
  if (data.footer) embed.setFooter({ text: data.footer.slice(0, 2048) });
  if (data.timestamp) embed.setTimestamp();
  for (const f of data.fields.slice(0, 25)) {
    embed.addFields({ name: f.name.slice(0, 256), value: f.value.slice(0, 1024), inline: Boolean(f.inline) });
  }
  return embed;
}

function buildLinkRows(buttons) {
  const rows = [];
  for (let i = 0; i < Math.min(buttons.length, 5); i += 5) {
    const row = new ActionRowBuilder();
    for (const b of buttons.slice(i, i + 5)) {
      row.addComponents(
        new ButtonBuilder()
          .setLabel(b.label.slice(0, 80))
          .setURL(b.url)
          // URL buttons MUST be Link style — colored style + URL = Discord 400
          // (the old send failed silently and buttons "never worked").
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
  return (
    `${DIVIDER}\n` +
    `${on(Boolean(data.title))} Title  ${on(Boolean(data.description))} Description  ` +
    `${on(Boolean(data.color))} Color  ${on(Boolean(data.image))} Image  ` +
    `${on(Boolean(data.thumbnail))} Thumbnail  ${on(Boolean(data.footer))} Footer  ` +
    `${on(data.timestamp)} Timestamp\n` +
    `${on(Boolean(data.fields.length))} Fields **${data.fields.length}**  ` +
    `${on(Boolean(data.buttons.length))} Buttons **${data.buttons.length}**  ` +
    `${on(data.everyone)} \`@everyone\`  ${on(data.here)} \`@here\``
  );
}

function panelComponents(data) {
  const row1 = new ActionRowBuilder().addComponents(
    btn('builder:edit:title', 'Title', ButtonStyle.Secondary),
    btn('builder:edit:description', 'Description', ButtonStyle.Secondary),
    btn('builder:edit:color', 'Color', ButtonStyle.Secondary),
    btn('builder:edit:image', 'Image', ButtonStyle.Secondary),
    btn('builder:edit:thumbnail', 'Thumbnail', ButtonStyle.Secondary)
  );
  const row2 = new ActionRowBuilder().addComponents(
    btn('builder:edit:footer', 'Footer', ButtonStyle.Secondary),
    btn(
      'builder:toggle:timestamp',
      `Timestamp: ${data.timestamp ? 'ON' : 'OFF'}`,
      data.timestamp ? ButtonStyle.Success : ButtonStyle.Secondary
    ),
    btn('builder:edit:fields', 'Fields', ButtonStyle.Secondary),
    btn('builder:edit:buttons', 'Buttons', ButtonStyle.Secondary)
  );
  const row3 = new ActionRowBuilder().addComponents(
    btn(
      'builder:mention:everyone',
      `@everyone ${data.everyone ? 'ON' : 'OFF'}`,
      data.everyone ? ButtonStyle.Success : ButtonStyle.Danger
    ),
    btn(
      'builder:mention:here',
      `@here ${data.here ? 'ON' : 'OFF'}`,
      data.here ? ButtonStyle.Success : ButtonStyle.Danger
    ),
    btn('builder:preview', 'Preview', ButtonStyle.Primary, EMOJIS.shine),
    btn('builder:send', 'Send', ButtonStyle.Success, EMOJIS.check),
    btn('builder:cancel', 'Cancel', ButtonStyle.Danger, EMOJIS.caution)
  );
  return [row1, row2, row3];
}

function btn(customId, label, style, emoji) {
  const b = new ButtonBuilder().setCustomId(customId).setLabel(label).setStyle(style);
  if (emoji) b.setEmoji(emoji);
  return b;
}

function welcomeEmbed(type) {
  const emoji = type === 'announce' ? EMOJIS.boost : EMOJIS.shine;
  return baseEmbed(type === 'announce' ? 'Announcement' : 'Embed Builder')
    .setTitle(`${emoji} ${type === 'announce' ? 'ANNOUNCEMENT' : 'EMBED'} BUILDER`)
    .setDescription(
      `${DIVIDER}\n` +
        `${EMOJIS.tick} Build your message with the buttons below — every input opens a modal (**10 minute** session).\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.gems} **INPUT FORMATS**\n` +
        `▸ **Fields** — one per line: \`Name | Value | inline\`\n` +
        `▸ **Buttons** — one per line: \`Label | URL | style\` (green/blue/grey/red)\n` +
        `▸ **Color** — hex like \`#f1c40f\`\n` +
        `${DIVIDER}\n` +
        `${EMOJIS.caution} Visible **only to you** until you press **Send**.`
    );
}

async function open(interaction, type) {
  const session = getSession(interaction.user.id, type, interaction.channelId);
  return respond(interaction, {
    embeds: [welcomeEmbed(type), baseEmbed('Builder').setDescription(statusLine(session.data))],
    components: panelComponents(session.data),
    flags: MessageFlags.Ephemeral,
  });
}

/* ------------------------------------------------------------- modals */

const FIELD_META = {
  title: { label: 'Embed Title', placeholder: 'e.g. 🔥 Flash Sale', short: true, max: 256 },
  description: { label: 'Embed Description', placeholder: 'Main body text…', short: false, max: 4096 },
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

async function askFields(interaction) {
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);
  const existing = session.data.fields
    .map((f) => `${f.name} | ${f.value} | ${f.inline}`)
    .join('\n');
  const modal = new ModalBuilder()
    .setCustomId('builder:fields')
    .setTitle('Set Fields (one per line)')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('value')
          .setLabel('Format: Name | Value | inline (true/false)')
          .setPlaceholder('Nitro 1 Month | Cheapest on the market | true')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setValue(existing.slice(0, 4000))
      )
    );
  await interaction.showModal(modal);
}

async function askButtons(interaction) {
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);
  const styleName = { [ButtonStyle.Success]: 'green', [ButtonStyle.Primary]: 'blue', [ButtonStyle.Secondary]: 'grey', [ButtonStyle.Danger]: 'red' };
  const existing = session.data.buttons
    .map((b) => `${b.label} | ${b.url} | ${styleName[b.style] || 'grey'}`)
    .join('\n');
  const modal = new ModalBuilder()
    .setCustomId('builder:buttons')
    .setTitle('Set Link Buttons (one per line)')
    .addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('value')
          .setLabel('Format: Label | URL | style (green/blue/grey/red)')
          .setPlaceholder('Join | https://discord.gg/… | green')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(false)
          .setValue(existing.slice(0, 4000))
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

async function refreshPanel(interaction, session, note) {
  const status = baseEmbed('Builder').setDescription(note ? `${note}\n${statusLine(session.data)}` : statusLine(session.data));
  const payload = {
    embeds: [welcomeEmbed(session.type), status],
    components: panelComponents(session.data),
    flags: MessageFlags.Ephemeral,
  };
  if (interaction.deferred || interaction.replied) return respond(interaction, payload);
  return respond(interaction, payload);
}

/* ------------------------------------------------------- router: buttons */

async function handleButton(interaction) {
  const parts = interaction.customId.split(':');
  const action = parts[1];
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);

  if (action === 'edit') return askField(interaction, parts[2]);
  if (action === 'fields') return askFields(interaction);
  if (action === 'buttons') return askButtons(interaction);

  if (action === 'toggle' && parts[2] === 'timestamp') {
    session.data.timestamp = !session.data.timestamp;
    return refreshPanel(interaction, session, '⏱️ Timestamp updated.');
  }

  if (action === 'mention') {
    session.data[parts[2]] = !session.data[parts[2]];
    return refreshPanel(interaction, session, `📣 \`@${parts[2]}\` is now **${session.data[parts[2]] ? 'ON' : 'OFF'}**.`);
  }

  if (action === 'preview') {
    return respond(interaction, {
      embeds: [
        buildEmbed(session.data).setFooter({
          text: `Nexcord • Preview — ${session.type === 'announce' ? 'Announcement' : 'Embed Builder'}`,
        }),
      ],
      components: buildLinkRows(session.data.buttons),
      flags: MessageFlags.Ephemeral,
    });
  }

  if (action === 'send') {
    const channel = await interaction.guild.channels.fetch(session.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Channel Missing', 'I can no longer send to that channel.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    const mentions = [];
    if (session.data.everyone) mentions.push('@everyone');
    if (session.data.here) mentions.push('@here');

    await channel.send({
      content: mentions.join(' ') || undefined,
      embeds: [buildEmbed(session.data)],
      components: buildLinkRows(session.data.buttons),
      allowedMentions: { parse: session.data.everyone || session.data.here ? ['everyone'] : [] },
    });

    endSession(interaction);
    return respond(interaction, {
      embeds: [
        baseEmbed('Builder')
          .setColor(colors.success)
          .setTitle('✅ Sent')
          .setDescription(`Your message was delivered to <#${channel.id}>.`),
      ],
      flags: MessageFlags.Ephemeral,
    });
  }

  if (action === 'cancel') {
    endSession(interaction);
    return respond(interaction, {
      embeds: [baseEmbed('Builder').setColor(colors.error).setTitle('🗑️ Builder cancelled.')],
      flags: MessageFlags.Ephemeral,
    });
  }

  throw new Error(`Unknown builder action: ${action}`);
}

/* -------------------------------------------------------- router: modals */

async function handleModal(interaction) {
  const session = requireSession(interaction);
  if (!session) return replyExpired(interaction);

  const parts = interaction.customId.split(':');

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

  if (parts[1] === 'fields') {
    const raw = interaction.fields.getTextInputValue('value');
    const fields = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [name, value, inline] = trimmed.split('|').map((s) => (s ?? '').trim());
      if (!name || !value) continue;
      fields.push({ name, value, inline: /^(true|1|yes|y)$/i.test(inline) });
    }
    if (fields.length > 25) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Too Many Fields', 'Maximum 25 fields allowed.')],
        flags: MessageFlags.Ephemeral,
      });
    }
    session.data.fields = fields;
    return refreshPanel(interaction, session, `🧩 **${fields.length}** field(s) set.`);
  }

  if (parts[1] === 'buttons') {
    const raw = interaction.fields.getTextInputValue('value');
    const styleMap = { green: ButtonStyle.Success, blue: ButtonStyle.Primary, grey: ButtonStyle.Secondary, gray: ButtonStyle.Secondary, red: ButtonStyle.Danger };
    const buttons = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [label, urlRaw, styleRaw] = trimmed.split('|').map((s) => (s ?? '').trim());
      if (!label || !urlRaw) continue;
      let url = urlRaw;
      // Friendly: auto-prefix bare links like "discord.gg/xyz" or "google.com/x".
      if (!/^https?:\/\//i.test(url) && /^[\w.-]+\.[a-z]{2,}([/?#].*)?$/i.test(url)) {
        url = `https://${url}`;
      }
      if (!/^https?:\/\/\S+$/i.test(url)) {
        return respond(interaction, {
          embeds: [errorEmbed('Builder', 'Invalid Button URL', `Enter a valid link for **${label}** — e.g. \`discord.gg/xyz\` or \`https://...\`.`)],
          flags: MessageFlags.Ephemeral,
        });
      }
      buttons.push({ label, url, style: styleMap[(styleRaw || 'grey').toLowerCase()] || ButtonStyle.Secondary });
    }
    if (buttons.length > 5) {
      return respond(interaction, {
        embeds: [errorEmbed('Builder', 'Too Many Buttons', 'Maximum 5 buttons allowed (Discord limit).')],
        flags: MessageFlags.Ephemeral,
      });
    }
    session.data.buttons = buttons;
    return refreshPanel(interaction, session, `🔘 **${buttons.length}** link button(s) set.`);
  }

  throw new Error(`Unknown builder modal: ${interaction.customId}`);
}

module.exports = { open, handleButton, handleModal };
