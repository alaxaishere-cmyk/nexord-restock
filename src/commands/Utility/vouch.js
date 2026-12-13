'use strict';

/**
 * /vouch — premium public vouches with a live counter.
 *   setup <#channel>  → where vouches are posted (Manage Messages)
 *   give [note]       → leave a vouch; container shows total count
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const fs = require('fs');
const path = require('path');
const { respond, box } = require('../../utils/box');
const { successEmbed, errorEmbed, quote } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const db = require('../../utils/database');
const logger = require('../../utils/logger');

const VOUCH_FILE = path.join(__dirname, '..', '..', 'data', 'vouches.json');
const DATE = () => new Date().toISOString().slice(0, 10);

function readVouches() {
  try {
    const doc = JSON.parse(fs.readFileSync(VOUCH_FILE, 'utf8'));
    return Array.isArray(doc.vouches) ? doc.vouches : [];
  } catch {
    return [];
  }
}

function writeVouches(list) {
  fs.writeFileSync(VOUCH_FILE, JSON.stringify({ vouches: list }, null, 2));
}

/** Premium public vouch container with live counter. */
function vouchPayload(note, user, total) {
  return box('Vouches')
    .heading(`${EMOJIS.tick} Nexcord - Vouches`)
    .rule()
    .quote(note || 'Trusted — instant delivery!')
    .rule()
    .text(`**🤝 Vouched by**\n${user} • ${DATE()}`)
    .rule()
    .text(`✨ **Total vouches:** \`${total}\``)
    .payload();
}

module.exports = {
  category: 'Store',
  aliases: ['vouch', 'vouches'],

  data: new SlashCommandBuilder()
    .setName('vouch')
    .setDescription('Vouch for the store — public, with a live counter')
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Set the channel where vouches are posted')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Vouches channel').addChannelTypes(ChannelType.GuildText)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('give')
        .setDescription('Leave a public vouch')
        .addStringOption((o) => o.setName('note').setDescription('Your vouch note').setMaxLength(300))
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'setup') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(interaction, {
          embeds: [errorEmbed('Vouches', 'Missing Permission', 'You need **Manage Messages** to set the vouches channel.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      db.config.update((cfg) => {
        cfg.vouchChannel = channel.id;
        return cfg;
      });
      logger.info(`Vouches channel set to #${channel.name} by ${interaction.user.id}`);
      return respond(interaction, {
        embeds: [successEmbed('Vouches', 'Channel Set', `Vouches will be posted in <#${channel.id}>.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    // give ------------------------------------------------------------
    const note = interaction.options.getString('note');
    const cfg = db.config.load();
    if (!cfg.vouchChannel) {
      return respond(interaction, {
        embeds: [errorEmbed('Vouches', 'Not Configured', `The vouches channel isn't set — an admin must run \`/vouch setup\` first.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    const channel = interaction.guild.channels.cache.get(cfg.vouchChannel)
      || await interaction.guild.channels.fetch(cfg.vouchChannel).catch(() => null);
    if (!channel || !channel.isTextBased()) {
      return respond(interaction, {
        embeds: [errorEmbed('Vouches', 'Channel Missing', 'The configured vouches channel no longer exists.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const list = readVouches();
    list.push({ userId: interaction.user.id, note: note || null, channelId: channel.id, at: Date.now() });
    writeVouches(list);

    await channel.send(vouchPayload(note, `<@${interaction.user.id}>`, list.length));
    logger.info(`Vouch by ${interaction.user.id} → #${channel.name} (total ${list.length})`);

    return respond(interaction, {
      embeds: [successEmbed('Vouches', 'Vouch Recorded', `${quote(`Your vouch is live — **total ${list.length}** ✨`)}`)],
      flags: MessageFlags.Ephemeral,
    });
  },
};
