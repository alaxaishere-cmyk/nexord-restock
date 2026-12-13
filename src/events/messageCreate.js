'use strict';

/**
 * Prefix command dispatcher (`!command`). Supports every command that exports
 * a `messageExecute(message, args)` function.
 */

const logger = require('../utils/logger');
const { errorEmbed } = require('../utils/embeds');
const { respond } = require('../utils/box');

module.exports = {
  name: 'messageCreate',

  async execute(message) {
    try {
      if (!message.guild || message.author.bot) return;

      // Any message inside a ticket channel resets the idle auto-delete timer.
      require('../utils/ticketManager').touchTicket(message.channel);

      // Embed builder chat input: while a field is pending, the user's next
      // message in that channel becomes the value (image-46 flow).
      if (await require('../panels/builderPanel').handleChatInput(message)) return;

      const configured = process.env.PREFIX || '!';
      const prefix = message.content.startsWith(configured)
        ? configured
        : message.content.startsWith('.')
          ? '.'
          : null;
      if (!prefix) return;

      const args = message.content.slice(prefix.length).trim().split(/\s+/).filter(Boolean);
      const name = args.shift()?.toLowerCase();
      if (!name) return;

      const client = message.client;
      const command =
        client.commands.get(name) ||
        client.commands.find((c) => Array.isArray(c.aliases) && c.aliases.includes(name));

      if (!command) return;
      if (typeof command.messageExecute !== 'function') {
        return respond(message, {
          embeds: [errorEmbed('System', 'Slash Only', `**/${command.data.name}** only works as a slash command.`)],
        });
      }

      await command.messageExecute(message, args);
    } catch (err) {
      logger.error(`Prefix command failed (msg=${message.id})`, err);
      try {
        await respond(message, {
          embeds: [errorEmbed('System', 'Command Failed', 'An error occurred while running that command.')],
        });
      } catch {
        /* ignore */
      }
    }
  },
};
