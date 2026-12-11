'use strict';

const logger = require('../utils/logger');
const { ActivityType } = require('discord.js');
const { syncEmojis } = require('../utils/emojis');

module.exports = {
  name: 'clientReady',
  once: true,

  async execute(client) {
    // Guard: never run twice.
    if (client.__nexordReady) return;
    client.__nexordReady = true;

    // Resolve custom emojis (animated/static prefix, names, fallbacks).
    syncEmojis(client);

    logger.info(`✔ Logged in as ${client.user.tag} (${client.user.id})`);
    logger.info(`✔ Serving ${client.guilds.cache.size} guild(s) • ${client.commands.size} commands`);

    client.user.setPresence({
      activities: [{ name: 'Nexord Management • Instant Delivery', type: ActivityType.Watching }],
      status: 'online',
    });

    // Ticket auto-delete sweeper (timer + idle), runs every 30s.
    if (!client.__nexordTicketSweep) {
      client.__nexordTicketSweep = setInterval(() => {
        const { sweepTickets } = require('../utils/ticketManager');
        sweepTickets(client).catch((err) => logger.error('Ticket sweep failed', err));
      }, 30_000);
    }

    // Guild nickname = brand name.
    for (const guild of client.guilds.cache.values()) {
      try {
        await guild.members.me.setNickname('Nexord Management');
        logger.info(`✔ Nickname set to "Nexord Management" in ${guild.name}`);
      } catch (err) {
        logger.warn(`Could not set nickname in ${guild.name}: ${err.message}`);
      }
    }
  },
};
