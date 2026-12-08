'use strict';

const logger = require('../utils/logger');
const { ActivityType } = require('discord.js');
const { syncEmojis } = require('../utils/emojis');

module.exports = {
  name: 'clientReady',
  once: true,

  execute(client) {
    // Guard: never run twice.
    if (client.__nexordReady) return;
    client.__nexordReady = true;

    // Resolve custom emojis (animated/static prefix, names, fallbacks).
    syncEmojis(client);

    logger.info(`✔ Logged in as ${client.user.tag} (${client.user.id})`);
    logger.info(`✔ Serving ${client.guilds.cache.size} guild(s) • ${client.commands.size} commands`);

    client.user.setPresence({
      activities: [{ name: 'Nexord Digital • Instant Delivery', type: ActivityType.Watching }],
      status: 'online',
    });
  },
};
