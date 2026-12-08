'use strict';

/**
 * Custom emojis for Nexord Digital (uploaded to the bot's server).
 * Discord renders custom emojis by ID — names are cosmetic only.
 *
 * Semantic keys are used across embeds, buttons and select menus.
 * Legacy aliases are kept so nothing breaks during the redesign.
 */
const EMOJIS = {
  /* ---- semantic (use these) ---- */
  cart: '<:435031shoppingcart:1579826733895524383>', // store / buy / catalog
  check: '<:354446checkmark:1579826796655026266>', // success / confirm
  caution: '<:315979dealwithcaution:1579826781404397710>', // errors / warnings
  tick: '<:381213tick:1579826778145296404>', // verified / paid / status
  ticket: '<:148365ticketnitro:1579826774953435197>', // tickets & orders
  nitro: '<:495162nitro:1579826805211402301>', // headline / Nitro category
  opal: '<:703966discordnitroopalbadge:1579826799771263087>', // Badges category
  legend: '<:493187giftinglegend:1579826784533225574>', // delivery / gold accent
  gift: '<:999108giftingluminar:1579826787058319370>', // deposit / balance
  boost: '<:53842nitroboost:1579826740337844305>', // restock alerts / energy
  shine: '<:70382boostshineanimation:1579826737187913830>', // preview / builder
  gems: '<:661370boostgemsmonth15:1579826753541775433>', // stats / price
  gems2: '<:70999boostgemsmonth2:1579826747287797770>', // stats accent
  standard: '<:standard:1579826772151771217>', // neutral / fallback

  /* ---- legacy aliases (old rose emojis → new set) ---- */
  crypto: '<:435031shoppingcart:1579826733895524383>',
  energy: '<:53842nitroboost:1579826740337844305>',
  chat: '<:70382boostshineanimation:1579826737187913830>',
  gavel: '<:148365ticketnitro:1579826774953435197>',
  admin: '<:381213tick:1579826778145296404>',
};

module.exports = { EMOJIS };
