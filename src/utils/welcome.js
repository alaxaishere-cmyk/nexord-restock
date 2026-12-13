'use strict';

/**
 * Shared welcome payload — premium container shown when someone joins.
 * Used by the guildMemberAdd event and /welcome test.
 */

const { boxify } = require('./box');
const { baseEmbed, colors, DIVIDER } = require('./embeds');

function welcomePayload(member) {
  const guild = member.guild;
  // V2 boxes forbid top-level content — the mention lives in the description
  // (TextDisplay), which pings via the client's default allowed mentions.
  const embed = baseEmbed('Welcome')
    .setColor(colors.gold)
    .setTitle(`👋 Welcome to ${guild.name}!`)
    .setDescription(
      `${DIVIDER}\n✨ ${member} — welcome aboard!\n📦 You are member **#${guild.memberCount}**\n${DIVIDER}\nType **/help** to explore what this server offers.`
    )
    .setImage(member.user.displayAvatarURL({ size: 256 }))
    .setTimestamp();

  return boxify({ embeds: [embed] });
}

module.exports = { welcomePayload };
