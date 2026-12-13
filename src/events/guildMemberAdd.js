'use strict';

/** Welcome message on member join (cfg.welcomeChannel + cfg.welcomeEnabled). */

const logger = require('../utils/logger');
const db = require('../utils/database');
const { welcomePayload } = require('../utils/welcome');

module.exports = {
  name: 'guildMemberAdd',

  async execute(member) {
    try {
      if (!member || !member.guild) return;
      const cfg = db.config.load();
      if (!cfg.welcomeEnabled || !cfg.welcomeChannel) return;

      const ch =
        member.guild.channels.cache.get(cfg.welcomeChannel) ||
        (await member.guild.channels.fetch(cfg.welcomeChannel).catch(() => null));
      if (!ch || typeof ch.send !== 'function') {
        logger.warn(`Welcome channel ${cfg.welcomeChannel} not found`);
        return;
      }

      await ch.send(welcomePayload(member, cfg));
    } catch (err) {
      logger.warn(`Welcome post failed: ${err.message}`);
    }
  },
};
