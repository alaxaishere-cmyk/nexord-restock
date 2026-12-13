'use strict';

/**
 * Welcome payload — plain embed so BOTH the member PFP (thumbnail, upper
 * right) and the banner (image, bottom) render. Container boxes cannot show
 * thumbnails, which is why this stays a classic embed.
 *
 * Text is configurable (cfg.welcomeMessage) with placeholders:
 *   {user} → mention (pings)   {server} → guild name   {count} → member count
 */

const { baseEmbed, colors } = require('./embeds');

const DEFAULT_MESSAGE = [
  '👑 · A NEW FACE, A NEW VIBE!',
  "We're so happy you're here, {user}! Explore the server, meet new people.",
  '',
  '✦ · START YOUR JOURNEY',
  '💎 · Check out the server & its features',
  '📋 · Meet our amazing staff team',
  '📖 · Read the guide before exploring',
  '🆘 · Need help? Ping our staff!',
  '',
  '✦ · QUICK LINKS',
  '🎉 · Enjoy your stay, make memories & have fun! — {count} members',
].join('\n');

function welcomePayload(member, cfg = {}) {
  const guild = member.guild;
  const raw = cfg.welcomeMessage || DEFAULT_MESSAGE;
  const text = String(raw)
    .split('{user}')
    .join(`${member}`)
    .split('{server}')
    .join(guild.name)
    .split('{count}')
    .join(String(guild.memberCount));

  const embed = baseEmbed('Welcome')
    .setColor(colors.gold)
    .setTitle(`💛 HEY THERE! ${member.user.username} WELCOME TO ${guild.name} <3`)
    .setDescription(text.slice(0, 4096))
    .setThumbnail(member.user.displayAvatarURL({ size: 256 }))
    .setTimestamp();

  if (cfg.welcomeBanner && /^https?:\/\//i.test(cfg.welcomeBanner)) {
    embed.setImage(cfg.welcomeBanner);
  }

  return { embeds: [embed] };
}

module.exports = { welcomePayload, DEFAULT_MESSAGE };
