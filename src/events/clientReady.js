'use strict';

const logger = require('../utils/logger');
const { ActivityType } = require('discord.js');

module.exports = {
  name: 'clientReady',
  once: true,

  execute(client) {
    // Guard: `ready` + `clientReady` may both fire depending on discord.js version.
    if (client.__nexordReady) return;
    client.__nexordReady = true;

    logger.info(`✔ Logged in as ${client.user.tag} (${client.user.id})`);
    logger.info(`✔ Serving ${client.guilds.cache.size} guild(s) • ${client.commands.size} commands`);

    client.user.setPresence({
      activities: [{ name: 'Nexord Digital • Instant Delivery', type: ActivityType.Watching }],
      status: 'online',
    });
  },
};
