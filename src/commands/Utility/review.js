'use strict';

/**
 * /review — premium store reviews.
 *   setup <#channel>            → where public reviews are posted (Manage Messages)
 *   give rating:1-5 [comment]   → post a premium review container publicly
 */

const { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } = require('discord.js');
const { respond, box } = require('../../utils/box');
const { successEmbed, errorEmbed, quote } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const db = require('../../utils/database');
const logger = require('../../utils/logger');

const DATE = () => new Date().toISOString().slice(0, 10);

/** Premium public review container. */
function reviewPayload(rating, comment, user) {
  const stars = '★'.repeat(rating) + '☆'.repeat(5 - rating);
  return box('Reviews')
    .heading(`${EMOJIS.shine} Nexcord - Reviews`)
    .rule()
    .text(`${stars}  **${rating}/5**`)
    .rule()
    .quote(comment || 'No comment provided.')
    .rule()
    .text(`**${EMOJIS.tick} Reviewer**\n${user} • ${DATE()}`)
    .payload();
}

async function resolveChannel(interaction, cfg) {
  if (!cfg.reviewsChannel) return null;
  const ch = interaction.guild.channels.cache.get(cfg.reviewsChannel)
    || await interaction.guild.channels.fetch(cfg.reviewsChannel).catch(() => null);
  if (!ch || !ch.isTextBased() || ch.type === ChannelType.GuildVoice) return null;
  return ch;
}

module.exports = {
  category: 'Store',
  aliases: ['review', 'reviews'],

  data: new SlashCommandBuilder()
    .setName('review')
    .setDescription('Premium customer reviews for the store')
    .addSubcommand((sub) =>
      sub
        .setName('setup')
        .setDescription('Set the channel where reviews are posted')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Reviews channel').addChannelTypes(ChannelType.GuildText)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName('give')
        .setDescription('Leave a public review for the store')
        .addIntegerOption((o) =>
          o.setName('rating').setDescription('Your rating (1-5)').setMinValue(1).setMaxValue(5).setRequired(true)
        )
        .addStringOption((o) =>
          o.setName('comment').setDescription('What did you think?').setMaxLength(500)
        )
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();

    if (sub === 'setup') {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
        return respond(interaction, {
          embeds: [errorEmbed('Reviews', 'Missing Permission', 'You need **Manage Messages** to set the reviews channel.')],
          flags: MessageFlags.Ephemeral,
        });
      }
      const channel = interaction.options.getChannel('channel') || interaction.channel;
      db.config.update((cfg) => {
        cfg.reviewsChannel = channel.id;
        return cfg;
      });
      logger.info(`Reviews channel set to #${channel.name} by ${interaction.user.id}`);
      return respond(interaction, {
        embeds: [successEmbed('Reviews', 'Channel Set', `Reviews will be posted in <#${channel.id}>.`)],
        flags: MessageFlags.Ephemeral,
      });
    }

    // give ------------------------------------------------------------
    const rating = interaction.options.getInteger('rating', true);
    const comment = interaction.options.getString('comment');
    const cfg = db.config.load();
    const channel = await resolveChannel(interaction, cfg);

    if (!channel) {
      return respond(interaction, {
        embeds: [
          errorEmbed(
            'Reviews',
            'Not Configured',
            `The reviews channel isn't set yet — an admin must run \`/review setup\` first.`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    await channel.send(reviewPayload(rating, comment, `<@${interaction.user.id}>`));
    logger.info(`Review ${rating}/5 by ${interaction.user.id} → #${channel.name}`);

    return respond(interaction, {
      embeds: [
        successEmbed(
          'Reviews',
          'Review Posted',
          `${quote(`Thanks for the **${rating}★** review — it's live in <#${channel.id}>!`)}`
        ),
      ],
      flags: MessageFlags.Ephemeral,
    });
  },
};
