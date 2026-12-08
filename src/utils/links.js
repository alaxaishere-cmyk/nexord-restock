'use strict';

/**
 * Public URL helpers for Link-style buttons (Open Store / Buy in Shop).
 * Order: config `storeUrl` → store channel deep-link → first text channel.
 */

const db = require('./database');

/** @param {import('discord.js').Guild|null} guild @returns {string} */
function storeUrl(guild) {
  let cfg = {};
  try {
    cfg = db.config.load() || {};
  } catch (_) {
    /* defaults below */
  }

  if (cfg.storeUrl) return cfg.storeUrl;

  if (guild && guild.id) {
    const storeCh = cfg.storeChannel || (cfg.channels && cfg.channels.store);
    if (storeCh) return `https://discord.com/channels/${guild.id}/${storeCh}`;

    const cache = guild.channels && guild.channels.cache;
    if (cache && typeof cache.find === 'function') {
      const ch = cache.find((c) => c && typeof c.isTextBased === 'function' && c.isTextBased());
      if (ch) return `https://discord.com/channels/${guild.id}/${ch.id}`;
    }
  }
  return 'https://discord.com/channels/@me';
}

module.exports = { storeUrl };
