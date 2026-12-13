'use strict';

/**
 * /welcome — welcome system setup.
 *   setup #channel  → set + enable the welcome channel (test post included)
 *   banner <img|url> → set the welcome banner image ('clear' removes it)
 *   message <text>   → custom description ({user} {server} {count}, 'reset' reverts)
 *   on | off | test  → toggle / preview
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

/** Post a preview to the welcome channel (or the current one) — best effort. */
async function postPreview(interaction, cfg) {
  let ch = null;
  if (cfg.welcomeChannel) {
    ch =
      interaction.guild.channels.cache.get(cfg.welcomeChannel) ||
      (await interaction.guild.channels.fetch(cfg.welcomeChannel).catch(() => null));
  }
  if (!ch || typeof ch.send !== 'function') ch = interaction.channel;
  if (!ch || typeof ch.send !== 'function') return null;
  try {
    await ch.send(welcomePayload(interaction.member, cfg));
    return ch;
  } catch {
    return null;
  }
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
    .addSubcommand((s) =>
      s
        .setName('banner')
        .setDescription('Set the welcome banner image (shows at the bottom)')
        .addAttachmentOption((o) => o.setName('image').setDescription('Upload a banner image').setRequired(false))
        .addStringOption((o) => o.setName('url').setDescription("Banner URL, or 'clear' to remove").setRequired(false))
    )
    .addSubcommand((s) =>
      s
        .setName('message')
        .setDescription('Custom welcome text ({user} {server} {count}; "reset" reverts)')
        .addStringOption((o) => o.setName('text').setDescription('Welcome text').setRequired(true).setMaxLength(1000))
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
      const fresh = db.config.load();
      const posted = await postPreview(interaction, fresh);
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Welcome',
            'Channel Set',
            posted
              ? `Welcome messages will post in <#${ch.id}> — ✅ test message posted above.`
              : `Saved <#${ch.id}>, but the test post failed — check my **View/Send/Embed** permissions there.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'banner') {
      const att = interaction.options.getAttachment('image');
      const urlArg = interaction.options.getString('url');

      if (att && att.url) {
        db.config.update((c) => {
          c.welcomeBanner = att.url;
          return c;
        });
        const fresh = db.config.load();
        const posted = await postPreview(interaction, fresh);
        return respond(interaction, {
          embeds: [
            successEmbed(
              'Welcome',
              'Banner Set',
              `Welcome banner updated (uploaded image)${posted ? ' — ✅ preview posted above.' : '.'}`
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      if (urlArg && urlArg.trim().toLowerCase() === 'clear') {
        db.config.update((c) => {
          delete c.welcomeBanner;
          return c;
        });
        return respond(interaction, {
          embeds: [successEmbed('Welcome', 'Banner Removed', 'The welcome banner was removed.')],
          flags: MessageFlags.Ephemeral,
        });
      }

      if (urlArg && /^https?:\/\//i.test(urlArg.trim())) {
        db.config.update((c) => {
          c.welcomeBanner = urlArg.trim();
          return c;
        });
        const fresh = db.config.load();
        const posted = await postPreview(interaction, fresh);
        return respond(interaction, {
          embeds: [
            successEmbed(
              'Welcome',
              'Banner Set',
              `Welcome banner updated${posted ? ' — ✅ preview posted above.' : '.'}`
            ),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      return respond(interaction, {
        embeds: [
          errorEmbed(
            'Welcome',
            'Banner Usage',
            'Upload an image with **image:** or pass **url:** `https://…` (use `url: clear` to remove).'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'message') {
      const text = interaction.options.getString('text', true).trim();
      if (text.toLowerCase() === 'reset') {
        db.config.update((c) => {
          delete c.welcomeMessage;
          return c;
        });
        return respond(interaction, {
          embeds: [successEmbed('Welcome', 'Message Reset', 'Back to the default welcome text.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      db.config.update((c) => {
        c.welcomeMessage = text;
        return c;
      });
      const fresh = db.config.load();
      const posted = await postPreview(interaction, fresh);
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Welcome',
            'Message Set',
            `Custom welcome text saved${posted ? ' — ✅ preview posted above.' : '.'}\nPlaceholders: \`{user}\` \`{server}\` \`{count}\``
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
            on ? `New members will be greeted in <#${cfg.welcomeChannel}>.` : 'Welcome messages are now **off**.'
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    if (sub === 'test') {
      const ch = await postPreview(interaction, cfg);
      if (!ch) {
        return respond(interaction, {
          embeds: [errorEmbed('Welcome', 'Send Failed', 'No channel available to post the preview.')],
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
      const fresh = db.config.load();
      try {
        await message.channel.send(welcomePayload(message.member, fresh));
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

    if (sub === 'banner') {
      const urlArg = (args[1] || '').trim();
      if (urlArg.toLowerCase() === 'clear') {
        db.config.update((c) => {
          delete c.welcomeBanner;
          return c;
        });
        return respond(message, { embeds: [successEmbed('Welcome', 'Banner Removed', 'The welcome banner was removed.')] });
      }
      if (!urlArg || !/^https?:\/\//i.test(urlArg)) {
        return respond(message, {
          embeds: [errorEmbed('Welcome', 'Banner Usage', 'Usage: `!welcome banner <image-url>` or `!welcome banner clear`.')],
        });
      }
      db.config.update((c) => {
        c.welcomeBanner = urlArg;
        return c;
      });
      return respond(message, { embeds: [successEmbed('Welcome', 'Banner Set', 'Welcome banner updated.')] });
    }

    if (sub === 'message') {
      const text = args.slice(1).join(' ').trim();
      if (!text) {
        return respond(message, {
          embeds: [errorEmbed('Welcome', 'Message Usage', 'Usage: `!welcome message <text>` or `!welcome message reset`.')],
        });
      }
      if (text.toLowerCase() === 'reset') {
        db.config.update((c) => {
          delete c.welcomeMessage;
          return c;
        });
        return respond(message, { embeds: [successEmbed('Welcome', 'Message Reset', 'Back to the default welcome text.')] });
      }
      db.config.update((c) => {
        c.welcomeMessage = text.slice(0, 1000);
        return c;
      });
      return respond(message, {
        embeds: [successEmbed('Welcome', 'Message Set', 'Custom welcome text saved. Placeholders: `{user}` `{server}` `{count}`')],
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
      try {
        await message.channel.send(welcomePayload(message.member, cfg));
      } catch (err) {
        return respond(message, { embeds: [errorEmbed('Welcome', 'Send Failed', err.message.slice(0, 300))] });
      }
      return respond(message, {
        embeds: [successEmbed('Welcome', 'Preview Posted', `Welcome preview posted in <#${message.channel.id}>.`)],
      });
    }

    return respond(message, {
      content:
        'Usage: `!welcome setup` · `!welcome banner <url>` · `!welcome message <text>` · `!welcome on|off|test`',
    });
  },
};
