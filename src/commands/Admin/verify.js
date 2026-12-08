'use strict';

/**
 * /verify — one-command verification wall.
 *
 *   /verify setup <#channel> [role]  → creates/uses the Verified role, locks
 *                                      every channel for @everyone, keeps the
 *                                      verify channel visible (read-only) and
 *                                      posts the premium Verify panel.
 *   /verify panel                   → re-post the Verify panel
 *   /verify status                  → current configuration
 *
 * Clicking **Verify** grants the role → all channels unlock.
 * The panel uses the premium container layout:
 *   title → divider → banner → divider → `>` quote → divider → button
 */

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} = require('discord.js');

const db = require('../../utils/database');
const {
  baseEmbed,
  successEmbed,
  errorEmbed,
  colors,
  DIVIDER,
  quote,
  attachImage,
} = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const { VERIFY_BANNER_IMAGE } = require('../../utils/constants');
const logger = require('../../utils/logger');

const MEMBER_PERMS = {
  ViewChannel: true,
  SendMessages: true,
  ReadMessageHistory: true,
  AttachFiles: true,
  EmbedLinks: true,
  AddReactions: true,
};

/* ------------------------------------------------------------ the panel */

function verifyPayload() {
  const embed = baseEmbed('Verify')
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.tick} NEXORD — VERIFY`)
    .setDescription(DIVIDER)
    .addFields({
      name: '​',
      value: `${DIVIDER}\n${quote(`Press **Verify** to unlock **all channels**!`)}\n${DIVIDER}`,
      inline: false,
    });

  const files = [];
  const banner = attachImage(embed, VERIFY_BANNER_IMAGE);
  if (banner) files.push(banner);

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('verify:claim')
      .setLabel('Verify')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.tick)
  );

  return { embeds: [embed], components: [row], files };
}

/* ------------------------------------------------------------ role setup */

async function ensureRole(guild, explicitRole) {
  if (explicitRole) {
    if (explicitRole.id === guild.id) throw new Error('Pick a normal role — not @everyone.');
    return explicitRole;
  }
  const existing = guild.roles.cache.find((r) => r.name === '✅ Verified');
  if (existing) return existing;
  return guild.roles.create({
    name: '✅ Verified',
    color: 0xf1c40f,
    reason: 'Nexord verification wall',
  });
}

/* ------------------------------------------------------------- locking */

async function lockChannels(guild, verifyChannel, role) {
  let locked = 0;
  const failed = [];
  const channels = guild.channels.cache.filter(
    (c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement
  );

  for (const ch of channels.values()) {
    try {
      if (ch.id === verifyChannel.id) {
        // Verify channel: everyone sees it, nobody types in it.
        await ch.permissionOverwrites.edit(guild.id, {
          ViewChannel: true,
          SendMessages: false,
          EmbedLinks: false,
          AddReactions: false,
        });
      } else {
        await ch.permissionOverwrites.edit(guild.id, { ViewChannel: false });
        await ch.permissionOverwrites.edit(role.id, MEMBER_PERMS);
      }
      locked += 1;
    } catch (err) {
      failed.push(ch.name);
      logger.warn(`Could not lock #${ch.name}: ${err.message}`);
    }
  }
  return { locked, failed };
}

/* ------------------------------------------------------- slash commands */

async function runSetup(interaction) {
  await interaction.deferReply({ flags: require('discord.js').MessageFlags.Ephemeral });

  const target = interaction.options.getChannel('channel');
  const explicitRole = interaction.options.getRole('role');

  let role;
  try {
    role = await ensureRole(interaction.guild, explicitRole);
  } catch (err) {
    return interaction.editReply({
      embeds: [errorEmbed('Verify', 'Role Problem', err.message)],
    });
  }

  const { locked, failed } = await lockChannels(interaction.guild, target, role);

  db.config.update((cfg) => {
    cfg.verifiedRole = role.id;
    cfg.verifyChannel = target.id;
    return cfg;
  });

  // Post the panel
  try {
    await target.send(verifyPayload());
  } catch (err) {
    return interaction.editReply({
      embeds: [
        errorEmbed(
          'Verify',
          'Panel Failed',
          `Role & permissions saved, but I could not post in <#${target.id}> — check my **Send Messages** / **Embed Links** perms there.\n${err.message}`
        ),
      ],
    });
  }

  logger.info(`Verify setup: role=${role.id}, ${locked} channels locked, panel → #${target.name}`);

  return interaction.editReply({
    embeds: [
      successEmbed(
        'Verify',
        'Verification Wall Active',
        `${DIVIDER}\n` +
          `${EMOJIS.tick} Panel posted in <#${target.id}>\n` +
          `${EMOJIS.legend} Role — <@&${role.id}>\n` +
          `${EMOJIS.gems} Channels locked — \`${locked}\`${failed.length ? ` (failed: ${failed.slice(0, 5).join(', ')})` : ''}\n` +
          `${DIVIDER}\n` +
          `${quote('Everyone now sees **only** the verify channel until they press **Verify**.')}`
      ),
    ],
  });
}

async function runPanel(interaction) {
  await interaction.channel.send(verifyPayload());
  return interaction.reply({
    embeds: [successEmbed('Verify', 'Panel Posted', `Verify panel is live in <#${interaction.channel.id}>.`)],
    flags: require('discord.js').MessageFlags.Ephemeral,
  });
}

function runStatus(interaction) {
  const cfg = db.config.load();
  const role = cfg.verifiedRole ? `<@&${cfg.verifiedRole}>` : '_not set_';
  const channel = cfg.verifyChannel ? `<#${cfg.verifyChannel}>` : '_not set_';
  return interaction.reply({
    embeds: [
      baseEmbed('Verify')
        .setTitle(`${EMOJIS.tick} VERIFY STATUS`)
        .setDescription(
          `${DIVIDER}\n${EMOJIS.legend} Role — ${role}\n${EMOJIS.ticket} Channel — ${channel}\n${DIVIDER}\n${quote('Re-run `/verify setup` anytime to re-lock and re-post.')}`
        ),
    ],
    flags: require('discord.js').MessageFlags.Ephemeral,
  });
}

/* --------------------------------------------------------- claim button */

async function handleButton(interaction) {
  if (interaction.customId !== 'verify:claim') {
    throw new Error(`Unknown verify button: ${interaction.customId}`);
  }

  const cfg = db.config.load();
  const payload = { flags: require('discord.js').MessageFlags.Ephemeral };

  if (!cfg.verifiedRole) {
    return interaction.reply({
      ...payload,
      embeds: [errorEmbed('Verify', 'Not Configured', 'An admin must run `/verify setup` first.')],
    });
  }

  const role = interaction.guild.roles.cache.get(cfg.verifiedRole);
  if (!role) {
    return interaction.reply({
      ...payload,
      embeds: [errorEmbed('Verify', 'Role Missing', 'The Verified role was deleted — run `/verify setup` again.')],
    });
  }

  if (interaction.member.roles.cache.has(role.id)) {
    return interaction.reply({
      ...payload,
      embeds: [
        successEmbed(
          'Verify',
          'Already Verified',
          `${quote('You already have access — enjoy!')}`
        ),
      ],
    });
  }

  try {
    await interaction.member.roles.add(role, 'Nexord verification');
  } catch (err) {
    logger.error('Verify role add failed', err);
    return interaction.reply({
      ...payload,
      embeds: [
        errorEmbed(
          'Verify',
          'Could Not Verify',
          'I am missing the **Manage Roles** permission (or the role is above mine).'
        ),
      ],
    });
  }

  logger.info(`Verified ${interaction.user.id} (${interaction.user.tag})`);
  return interaction.reply({
    ...payload,
    embeds: [
      successEmbed(
        'Verify',
        'Verified!',
        `${DIVIDER}\n${quote('Welcome! **All channels** are now unlocked for you.')}\n${DIVIDER}`
      ),
    ],
  });
}

/* -------------------------------------------------------------- export */

module.exports = {
  category: 'Admin',
  aliases: ['verify'],
  handleButton,

  data: new SlashCommandBuilder()
    .setName('verify')
    .setDescription('Verification wall — lock the server behind a Verify button')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Create role, lock channels and post the Verify panel')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Where the Verify panel goes').addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
        .addRoleOption((o) => o.setName('role').setDescription('Verified role (default: auto-create ✅ Verified)'))
    )
    .addSubcommand((sub) =>
      sub.setName('panel').setDescription('Re-post the Verify panel in this channel')
    )
    .addSubcommand((sub) => sub.setName('status').setDescription('Show current verification config')),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    if (sub === 'setup') return runSetup(interaction);
    if (sub === 'panel') return runPanel(interaction);
    if (sub === 'status') return runStatus(interaction);
  },

  async messageExecute(message, args) {
    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return message.reply({ embeds: [errorEmbed('Verify', 'Admin Only', 'You need Administrator permission.')] });
    }
    const sub = (args[0] || 'status').toLowerCase();
    if (sub === 'panel') {
      await message.channel.send(verifyPayload());
      return message.reply({ embeds: [successEmbed('Verify', 'Panel Posted', 'Verify panel is live here.')] });
    }
    return message.reply({
      embeds: [
        baseEmbed('Verify')
          .setTitle(`${EMOJIS.tick} VERIFY STATUS`)
          .setDescription(
            `${DIVIDER}\n${quote('Use `/verify setup #channel` from Discord to configure the wall.')}\n${DIVIDER}`
          ),
      ],
    });
  },
};
