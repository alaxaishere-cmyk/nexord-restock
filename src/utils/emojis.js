'use strict';

/**
 * Custom emojis for Nexord Digital.
 *
 * `syncEmojis(client)` runs on ready and rewrites every emoji string to the
 * CORRECT form by resolving the ID against the bot's guilds:
 *   • animated → `<a:name:id>`, static → `<:name:id>` (fixes invisible emojis)
 *   • current name is always used (renames can never break rendering)
 *   • unknown/missing emoji → safe unicode fallback (never raw text)
 */

const EMOJIS = {
  /* ---- semantic (use these) ---- */
  cart: '<:435031shoppingcart:1579826733895524383>',
  check: '<:354446checkmark:1579826796655026266>',
  caution: '<:315979dealwithcaution:1579826781404397710>',
  tick: '<:381213tick:1579826778145296404>',
  ticket: '<:148365ticketnitro:1579826774953435197>',
  nitro: '<:495162nitro:1579826805211402301>',
  opal: '<:703966discordnitroopalbadge:1579826799771263087>',
  legend: '<:493187giftinglegend:1579826784533225574>',
  gift: '<:999108giftingluminar:1579826787058319370>',
  boost: '<:53842nitroboost:1579826740337844305>',
  shine: '<:70382boostshineanimation:1579826737187913830>',
  gems: '<:661370boostgemsmonth15:1579826753541775433>',
  gems2: '<:70999boostgemsmonth2:1579826747287797770>',
  standard: '<:standard:1579826772151771217>',

  /* ---- legacy aliases ---- */
  crypto: '<:435031shoppingcart:1579826733895524383>',
  energy: '<:53842nitroboost:1579826740337844305>',
  chat: '<:70382boostshineanimation:1579826737187913830>',
  gavel: '<:148365ticketnitro:1579826774953435197>',
  admin: '<:381213tick:1579826778145296404>',
};

const UNICODE_FALLBACK = {
  cart: '🛒', check: '✅', caution: '⚠️', tick: '✔️', ticket: '🎫',
  nitro: '🎮', opal: '💠', legend: '👑', gift: '🎁', boost: '🚀',
  shine: '✨', gems: '💎', gems2: '💎', standard: '📦',
  crypto: '🛒', energy: '🚀', chat: '✨', gavel: '🎫', admin: '✔️',
};

function parse(str) {
  const m = /^<a?:([\w]+):(\d+)>$/.exec(String(str || ''));
  return m ? { name: m[1], id: m[2], animated: String(str).startsWith('<a:') } : null;
}

/** Resolve every EMOJIS entry against the bot's guild emoji registry. */
function syncEmojis(client) {
  try {
    const registry = new Map();
    for (const guild of client.guilds.cache.values()) {
      for (const emoji of guild.emojis.cache.values()) registry.set(String(emoji.id), emoji);
    }
    for (const [key, value] of Object.entries(EMOJIS)) {
      const p = parse(value);
      if (!p) continue; // already a unicode fallback
      const found = registry.get(p.id);
      if (found) {
        EMOJIS[key] = `<${found.animated ? 'a' : ''}:${found.name}:${found.id}>`;
      } else {
        EMOJIS[key] = UNICODE_FALLBACK[key] || '⭐';
      }
    }

    // Live re-sync when guild emojis change.
    if (!client.__emojiSynced) {
      client.__emojiSynced = true;
      const resync = () => setTimeout(() => { try { syncEmojis(client); } catch { /* ignore */ } }, 1000);
      client.on('emojiCreate', resync);
      client.on('emojiUpdate', resync);
      client.on('emojiDelete', resync);
      client.on('guildCreate', resync);
    }
  } catch (err) {
    // Never let emoji syncing break the bot.
  }
}

/** Emoji-object form for select-menu options: { name, id, animated }. */
function emojiObj(key) {
  const v = EMOJIS[key];
  const p = parse(v);
  if (p) return { name: p.name, id: p.id, animated: p.animated };
  return { name: v || '⭐' };
}

module.exports = { EMOJIS, syncEmojis, emojiObj };
