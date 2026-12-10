'use strict';

/** /ping — latency & health check. */

const { SlashCommandBuilder, MessageFlags } = require('discord.js');
const { respond, boxify } = require('../../utils/box');
const { baseEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');

module.exports = {
  category: 'Utility',
  aliases: ['ping', 'p'],

  data: new SlashCommandBuilder().setName('ping').setDescription('Check bot latency and health'),

  async execute(interaction) {
    const sent = await respond(interaction, { content: 'Pinging…', fetchReply: true, flags: MessageFlags.Ephemeral });
    const roundtrip = sent.createdTimestamp - interaction.createdTimestamp;
    return respond(interaction, {
      embeds: [
        baseEmbed('System')
          .setColor(colors.success)
          .setTitle(`${EMOJIS.boost} PONG!`)
          .setDescription(`${DIVIDER}\n${EMOJIS.tick} Nexord Digital is online and healthy.`)
          .addFields(
            { name: `${EMOJIS.gems2} Latency`, value: `\`${roundtrip}ms\``, inline: true },
            { name: `${EMOJIS.shine} WebSocket`, value: `\`${Math.round(interaction.client.ws.ping)}ms\``, inline: true },
            { name: `${EMOJIS.legend} Uptime`, value: `\`${formatUptime(interaction.client.uptime)}\``, inline: true }
          ),
      ],
      content: null,
    });
  },

  async messageExecute(message) {
    const start = Date.now();
    const sent = await respond(message, 'Pinging…');
    await sent.edit(boxify({
      content: null,
      embeds: [
        baseEmbed('System')
          .setColor(colors.success)
          .setTitle(`${EMOJIS.boost} PONG!`)
          .setDescription(`${DIVIDER}\n${EMOJIS.tick} Nexord Digital is online and healthy.`)
          .addFields(
            { name: `${EMOJIS.gems2} Latency`, value: `\`${Date.now() - start}ms\``, inline: true },
            { name: `${EMOJIS.shine} WebSocket`, value: `\`${Math.round(message.client.ws.ping)}ms\``, inline: true },
            { name: `${EMOJIS.legend} Uptime`, value: `\`${formatUptime(message.client.uptime)}\``, inline: true }
          ),
      ],
    }));
  },
};

function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${d}d ${h}h ${m}m ${sec}s`;
}
