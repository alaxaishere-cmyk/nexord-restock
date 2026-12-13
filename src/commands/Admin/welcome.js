'use strict';

/**
 * /welcome — welcome system setup.
 *   setup #channel → set + enable the welcome channel (test post included)
 *   on | off       → toggle
 *   test           → post a preview
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');
const { successEmbed, errorEmbed } = require('../../utils/embeds');
const db = require('../../utils/database');
const { welcomePayload } = require('../../utils/welcome');

function canPost(guild, channelId) {
  const ch = guild.channels.cache.get(channelId);
  if (!ch || typeof ch.send !== 'function') return null;
  const perms = ch.permissionsFor(guild.members.me);
  if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) return false;
  return ch;
}

module.exports = {
  category: 'Admin',
  aliases: ['welcome'],

  data: new SlashCommandBuilder()
    .setName('welcome')
    .setDescription('Welcome system — greet new members in a channel')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((s) =>
      s
        .setName('setup')
        .setDescription('Set the welcome channel (enables + posts a test)')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Where welcomes post').addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
    )
    .addSubcommand((s) => s.setName('on').setDescription('Enable welcome messages'))
    .addSubcommand((s) => s.setName('off').setDescription('Disable welcome messages'))
    .addSubcommand((s) => s.setName('test').setDescription('Post a welcome preview')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const cfg = db.config.load();

    if (sub === 'setup') {
      const ch = interaction.options.getChannel('channel');
      const perms = ch.permissionsFor(interaction.guild.members.me);
      if (!perms?.has(['ViewChannel', 'SendMessages', 'EmbedLinks'])) {
        return respond(interaction, {
          embeds: [
            errorEmbed(
              'Welcome',
              'Missing Permission',
              `I need **View Channel, Send Messages & Embed Links** in <#${ch.id}>.`
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }
      db.config.update((c) => {
        c.welcomeChannel = ch.id;
        c.welcomeEnabled = true;
        return c;
      });
      try {
        await ch.send(welcomePayload(interaction.member));
      } catch {
        /* test post is best-effort */
      }
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Welcome',
            'Channel Set',
            `Welcome messages will post in <#${ch.id}> — ✅ test message posted above.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'on' || sub === 'off') {
      const on = sub === 'on';
      if (on && !cfg.welcomeChannel) {
        return respond(interaction, {
          embeds: [errorEmbed('Welcome', 'No Channel Yet', 'Set a channel first: `/welcome setup #channel`.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      db.config.update((c) => {
        c.welcomeEnabled = on;
        return c;
      });
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Welcome',
            on ? 'Enabled' : 'Disabled',
            on
              ? `New members will be greeted in <#${cfg.welcomeChannel}>.`
              : 'Welcome messages are now **off**.'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'test') {
      const ch = canPost(interaction.guild, cfg.welcomeChannel) || interaction.channel;
      try {
        await ch.send(welcomePayload(interaction.member));
      } catch (err) {
        return respond(interaction, {
          embeds: [errorEmbed('Welcome', 'Send Failed', err.message.slice(0, 300))],
          flags: MessageFlags.Ephemeral,
        });
      }
      return respond(interaction, {
        embeds: [successEmbed('Welcome', 'Preview Posted', `Welcome preview posted in <#${ch.id}>.`)],
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async messageExecute(message, args) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return respond(message, { content: 'You need Administrator permission to use `!welcome`.' });
    }
    const sub = (args[0] || '').toLowerCase();
    const cfg = db.config.load();

    if (sub === 'setup') {
      db.config.update((c) => {
        c.welcomeChannel = message.channel.id;
        c.welcomeEnabled = true;
        return c;
      });
      try {
        await message.channel.send(welcomePayload(message.member));
      } catch {
        /* best-effort */
      }
      return respond(message, {
        embeds: [
          successEmbed(
            'Welcome',
            'Channel Set',
            `Welcome messages will post in <#${message.channel.id}> — ✅ test message posted above.`
          ),
        ],
      });
    }

    if (sub === 'on' || sub === 'off') {
      const on = sub === 'on';
      if (on && !cfg.welcomeChannel) {
        return respond(message, {
          embeds: [errorEmbed('Welcome', 'No Channel Yet', 'Set a channel first: `!welcome setup` (in the channel).')],
        });
      }
      db.config.update((c) => {
        c.welcomeEnabled = on;
        return c;
      });
      return respond(message, {
        embeds: [successEmbed('Welcome', on ? 'Enabled' : 'Disabled', on ? 'Welcome messages are **on**.' : 'Welcome messages are **off**.')],
      });
    }

    if (sub === 'test') {
      const ch = canPost(message.guild, cfg.welcomeChannel) || message.channel;
      try {
        await ch.send(welcomePayload(message.member));
      } catch (err) {
        return respond(message, { embeds: [errorEmbed('Welcome', 'Send Failed', err.message.slice(0, 300))] });
      }
      return respond(message, {
        embeds: [successEmbed('Welcome', 'Preview Posted', `Welcome preview posted in <#${ch.id}>.`)],
      });
    }

    return respond(message, {
      content: 'Usage: `!welcome setup` (in the welcome channel) · `!welcome on|off` · `!welcome test`',
    });
  },
};
