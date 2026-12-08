'use strict';

/**
 * Embed builders + local asset helpers.
 * Theme: premium dark mode with gold accents, structured `▸` layout,
 * `━━━` dividers and server-custom emojis.
 */

const fs = require('fs');
const path = require('path');
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { EMOJIS } = require('./emojis');

const ASSETS_DIR = path.join(__dirname, '..', 'assets');

const colors = {
  gold: 0xf1c40f,
  success: 0x57f287,
  error: 0xed4245,
  blurple: 0x5865f2,
  dark: 0x2b2d31,
  white: 0xffffff,
};

const DIVIDER = '━━━━━━━━━━━━━━━━━━━━';
const BULLET = '▸';

/** Base embed: gold accent + "Nexord Digital • [System]" footer. */
function baseEmbed(system = 'System') {
  return new EmbedBuilder()
    .setColor(colors.gold)
    .setFooter({ text: `Nexord Digital • ${system}` })
    .setTimestamp();
}

/** `> quoted` instruction line (container style). */
function quote(text) {
  return `> ${text}`;
}

/**
 * Container-style frame: every reply gets a divider above + below the body
 * (skipped when the body already carries its own dividers).
 */
function frame(description) {
  const body = String(description || '');
  return body.includes(DIVIDER) ? body : `${DIVIDER}\n${body}\n${DIVIDER}`;
}

function successEmbed(system, title, description) {
  return baseEmbed(system)
    .setColor(colors.success)
    .setTitle(`${EMOJIS.check} ${title}`)
    .setDescription(frame(description));
}

function errorEmbed(system, title, description) {
  return baseEmbed(system)
    .setColor(colors.error)
    .setTitle(`${EMOJIS.caution} ${title}`)
    .setDescription(frame(description));
}

/* --------------------------------------------------------------- assets */

function assetPath(name) {
  return path.join(ASSETS_DIR, name);
}

function assetExists(name) {
  try {
    return fs.existsSync(assetPath(name));
  } catch {
    return false;
  }
}

function assetFile(name) {
  return new AttachmentBuilder(assetPath(name), { name });
}

/**
 * Attaches a local asset to an embed as `attachment://<name>`.
 * Returns the AttachmentBuilder (or null when the file is missing).
 */
function attachImage(embed, name) {
  if (!name || !assetExists(name)) return null;
  embed.setImage(`attachment://${name}`);
  return assetFile(name);
}

/** Same, but for the embed thumbnail (top-right box). */
function attachThumbnail(embed, name) {
  if (!name || !assetExists(name)) return null;
  embed.setThumbnail(`attachment://${name}`);
  return assetFile(name);
}

module.exports = {
  colors,
  DIVIDER,
  BULLET,
  baseEmbed,
  successEmbed,
  errorEmbed,
  quote,
  frame,
  ASSETS_DIR,
  assetPath,
  assetExists,
  assetFile,
  attachImage,
  attachThumbnail,
};
