const { MessageFlags } = require('discord.js');
const { respond, boxify } = require('../utils/box');
'use strict';

/**
 * Central interaction router: slash commands, buttons, select menus and modals.
 * Everything is wrapped in try/catch so no interaction can crash the process.
 */

const logger = require('../utils/logger');
const { errorEmbed } = require('../utils/embeds');

module.exports = {
  name: 'interactionCreate',

  async execute(interaction) {
    try {
      /* ------------------------------------------------- slash commands */
      if (interaction.isChatInputCommand()) {
        const command = interaction.client.commands.get(interaction.commandName);
        if (!command) {
          return respond(interaction, {
            embeds: [errorEmbed('System', 'Unknown Command', 'This command is not registered.')],
            flags: MessageFlags.Ephemeral,
          });
        }
        await command.execute(interaction);
        return;
      }

      /* ------------------------------------------------------- buttons */
      if (interaction.isButton()) {
        const ns = interaction.customId.split(':')[0];
        switch (ns) {
          case 'store':
            return await require('../panels/storePanel').handleButton(interaction);
          case 'deposit':
            return await require('../panels/depositPanel').handleButton(interaction);
          case 'builder':
            return await require('../panels/builderPanel').handleButton(interaction);
          case 'ticket':
            return await require('../utils/ticketManager').handleButton(interaction);
          case 'product':
            return await require('../commands/Admin/product').handleButton(interaction);
          case 'verify':
            return await require('../commands/Admin/verify').handleButton(interaction);
          default:
            return respond(interaction, {
              embeds: [errorEmbed('System', 'Unknown Button', 'This button is not handled.')],
              flags: MessageFlags.Ephemeral,
            });
        }
      }

      /* ------------------------------------------------- select menus */
      if (interaction.isStringSelectMenu()) {
        const ns = interaction.customId.split(':')[0];
        if (ns === 'store') return await require('../panels/storePanel').handleSelect(interaction);
        if (ns === 'help') return await require('../commands/Utility/help').handleSelect(interaction);
        if (ns === 'ticket') return await require('../commands/Utility/ticket').handleSelect(interaction);
        return respond(interaction, {
          embeds: [errorEmbed('System', 'Unknown Menu', 'This menu is not handled.')],
          flags: MessageFlags.Ephemeral,
        });
      }

      /* ------------------------------------------------------- modals */
      if (interaction.isModalSubmit()) {
        const ns = interaction.customId.split(':')[0];
        switch (ns) {
          case 'store':
            return await require('../panels/storePanel').handleModal(interaction);
          case 'builder':
            return await require('../panels/builderPanel').handleModal(interaction);
          case 'product':
            return await require('../commands/Admin/product').handleModal(interaction);
          case 'deposit':
            return await require('../utils/ticketManager').handleModal(interaction);
          default:
            return respond(interaction, {
              embeds: [errorEmbed('System', 'Unknown Modal', 'This modal is not handled.')],
              flags: MessageFlags.Ephemeral,
            });
        }
      }
    } catch (err) {
      if (err && err.code === 10062) {
        logger.warn(`Expired interaction skipped (id=${interaction.customId || interaction.commandName})`);
        return;
      }
      logger.error(`Interaction failed (user=${interaction.user?.id}, id=${interaction.customId || interaction.commandName})`, err);
      const payload = {
        embeds: [errorEmbed('System', 'Something Broke', 'An error occurred while processing that. Please try again.')],
        flags: MessageFlags.Ephemeral,
      };
      try {
        if (interaction.deferred || interaction.replied) await interaction.followUp(boxify(payload));
        else await respond(interaction, payload);
      } catch {
        /* interaction already dead — nothing we can do */
      }
    }
  },
};
