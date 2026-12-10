'use strict';

/**
 * /wallet — check your balance; admins can credit/debit/set balances.
 */

const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { respond } = require('../../utils/box');

const db = require('../../utils/database');
const { baseEmbed, successEmbed, errorEmbed, colors, DIVIDER } = require('../../utils/embeds');
const { EMOJIS } = require('../../utils/emojis');
const logger = require('../../utils/logger');

function isAdmin(interaction) {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator));
}

function balanceEmbed(userId, label = 'Wallet') {
  const balance = db.getBalance(userId);
  return baseEmbed(label)
    .setColor(colors.gold)
    .setTitle(`${EMOJIS.gift} WALLET BALANCE`)
    .setDescription(
      `${DIVIDER}\n${EMOJIS.tick} <@${userId}>\n${EMOJIS.gems} Balance — **₹${balance}**\n${DIVIDER}\n${EMOJIS.legend} Top up instantly with \`/deposit\`.`
    );
}

module.exports = {
  category: 'Store',
  aliases: ['wallet', 'bal', 'balance'],

  data: new SlashCommandBuilder()
    .setName('wallet')
    .setDescription('Check your wallet balance (admin: manage balances)')
    .addSubcommand((sub) =>
      sub
        .setName('balance')
        .setDescription('Show a wallet balance')
        .addUserOption((o) => o.setName('user').setDescription('User (default: you)'))
    )
    .addSubcommand((sub) =>
      sub
        .setName('credit')
        .setDescription('[Admin] Add funds to a wallet')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Amount in ₹').setRequired(true).setMinValue(0.01))
    )
    .addSubcommand((sub) =>
      sub
        .setName('debit')
        .setDescription('[Admin] Remove funds from a wallet')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('Amount in ₹').setRequired(true).setMinValue(0.01))
    )
    .addSubcommand((sub) =>
      sub
        .setName('set')
        .setDescription('[Admin] Set a wallet balance')
        .addUserOption((o) => o.setName('user').setDescription('User').setRequired(true))
        .addNumberOption((o) => o.setName('amount').setDescription('New balance in ₹').setRequired(true).setMinValue(0))
    ),

  async execute(interaction) {
    const sub = interaction.options.getSubcommand();
    const target = interaction.options.getUser('user') || interaction.user;

    if (sub === 'balance') {
      return respond(interaction, { embeds: [balanceEmbed(target.id)], flags: MessageFlags.Ephemeral });
    }

    if (!isAdmin(interaction)) {
      return respond(interaction, {
        embeds: [errorEmbed('Wallet', 'Admin Only', 'You need Administrator permission for that.')],
        flags: MessageFlags.Ephemeral,
      });
    }

    const amount = interaction.options.getNumber('amount');
    try {
      let newBalance;
      if (sub === 'credit') newBalance = db.credit(target.id, amount);
      else if (sub === 'debit') newBalance = db.debit(target.id, amount);
      else newBalance = db.setBalance(target.id, amount);

      logger.info(`Wallet ${sub}: ${target.id} ${amount} → ${newBalance}`);
      return respond(interaction, {
        embeds: [
          successEmbed(
            'Wallet',
            `Wallet ${sub.charAt(0).toUpperCase() + sub.slice(1)}ed`,
            `<@${target.id}> — **₹${newBalance}**`
          ),
        ],
        flags: MessageFlags.Ephemeral,
      });
    } catch (err) {
      return respond(interaction, {
        embeds: [errorEmbed('Wallet', 'Failed', err.message)],
        flags: MessageFlags.Ephemeral,
      });
    }
  },

  async messageExecute(message, args) {
    const sub = (args[0] || 'balance').toLowerCase();
    const target = message.mentions.users.first() || message.author;
    const reply = (p) => respond(message, p);

    if (sub === 'balance' || sub === 'bal') return reply({ embeds: [balanceEmbed(target.id)] });

    if (!message.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return reply({ embeds: [errorEmbed('Wallet', 'Admin Only', 'You need Administrator permission.')] });
    }

    const amount = Number.parseFloat(args[2]);
    if (!Number.isFinite(amount) || amount <= 0) {
      return reply({ embeds: [errorEmbed('Wallet', 'Usage', `!wallet ${sub} @user <amount>`)] });
    }
    try {
      let newBalance;
      if (sub === 'credit') newBalance = db.credit(target.id, amount);
      else if (sub === 'debit') newBalance = db.debit(target.id, amount);
      else if (sub === 'set') newBalance = db.setBalance(target.id, amount);
      else return reply({ embeds: [errorEmbed('Wallet', 'Unknown', 'Usage: `!wallet <balance|credit|debit|set>`')] });
      return reply({
        embeds: [successEmbed('Wallet', 'Done', `<@${target.id}> — **₹${newBalance}**`)],
      });
    } catch (err) {
      return reply({ embeds: [errorEmbed('Wallet', 'Failed', err.message)] });
    }
  },
};
