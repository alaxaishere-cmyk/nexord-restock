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
  MessageFlags,
} = require('discord.js');
const { respond, box, loadingPayload } = require('../../utils/box');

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
  return box('Verify')
    .heading(`${EMOJIS.tick} Nexcord - Verify`)
    .rule()
    .image(VERIFY_BANNER_IMAGE)
    .rule()
    .quote('Press **Verify** to unlock **all channels**!')
    .rule()
    .row(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('verify:claim')
          .setLabel('Verify')
          .setStyle(ButtonStyle.Success)
          .setEmoji(EMOJIS.tick)
      )
    )
    .payload();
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
    reason: 'Nexcord verification wall',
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
  await respond(interaction, loadingPayload('Setting up the verification wall…'));

  const target = interaction.options.getChannel('channel');
  const explicitRole = interaction.options.getRole('role');

  let role;
  try {
    role = await ensureRole(interaction.guild, explicitRole);
  } catch (err) {
    return respond(interaction, {
      embeds: [errorEmbed('Verify', 'Role Problem', err.message)],
    });
  }

  const me = interaction.guild.members.me;
  if (me && !me.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return respond(interaction, {
      embeds: [errorEmbed('Verify', 'Missing Permission', 'I need the **Manage Roles** permission to create/grant the Verified role.')],
    });
  }
  if (me && role.position >= me.roles.highest.position) {
    return respond(interaction, {
      embeds: [
        errorEmbed(
          'Verify',
          'Role Hierarchy',
          `The role <@&${role.id}> sits **at or above** my highest role — move it below mine (Server Settings → Roles) and re-run \`/verify setup\`.`
        ),
      ],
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
    return respond(interaction, {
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

  return respond(interaction, {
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
  return respond(interaction, {
    embeds: [successEmbed('Verify', 'Panel Posted', `Verify panel is live in <#${interaction.channel.id}>.`)],
    flags: require('discord.js').MessageFlags.Ephemeral,
  });
}

function runStatus(interaction) {
  const cfg = db.config.load();
  const role = cfg.verifiedRole ? `<@&${cfg.verifiedRole}>` : '_not set_';
  const channel = cfg.verifyChannel ? `<#${cfg.verifyChannel}>` : '_not set_';
  return respond(interaction, {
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

/** 🎫 Open Ticket shortcut shown after verifying. */
function openTicketRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:open')
      .setLabel('Open Ticket')
      .setStyle(ButtonStyle.Success)
      .setEmoji(EMOJIS.ticket)
  );
}


async function handleButton(interaction) {
  if (interaction.customId !== 'verify:claim') {
    throw new Error(`Unknown verify button: ${interaction.customId}`);
  }

  const cfg = db.config.load();
  const payload = { flags: require('discord.js').MessageFlags.Ephemeral };

  if (!cfg.verifiedRole) {
    return respond(interaction, {
      ...payload,
      embeds: [errorEmbed('Verify', 'Not Configured', 'An admin must run `/verify setup` first.')],
    });
  }

  const role = interaction.guild.roles.cache.get(cfg.verifiedRole);
  if (!role) {
    return respond(interaction, {
      ...payload,
      embeds: [errorEmbed('Verify', 'Role Missing', 'The Verified role was deleted — run `/verify setup` again.')],
    });
  }

  if (interaction.member.roles.cache.has(role.id)) {
    return respond(interaction, {
      ...payload,
      embeds: [
        successEmbed(
          'Verify',
          'Already Verified',
          `${quote('You already have access — enjoy!')}`
        ),
      ],
      components: [openTicketRow()],
    });
  }

  try {
    await interaction.member.roles.add(role, 'Nexcord verification');
  } catch (err) {
    logger.error('Verify role add failed', err);
    return respond(interaction, {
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
  return respond(interaction, {
    ...payload,
    embeds: [
      successEmbed(
        'Verify',
        'Verified!',
        `${DIVIDER}\n${quote('Welcome! **All channels** are now unlocked for you.')}\n${DIVIDER}`
      ),
    ],
    components: [openTicketRow()],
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
      return respond(message, { embeds: [errorEmbed('Verify', 'Admin Only', 'You need Administrator permission.')] });
    }
    const sub = (args[0] || 'status').toLowerCase();
    if (sub === 'panel') {
      await message.channel.send(verifyPayload());
      return respond(message, { embeds: [successEmbed('Verify', 'Panel Posted', 'Verify panel is live here.')] });
    }
    return respond(message, {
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
