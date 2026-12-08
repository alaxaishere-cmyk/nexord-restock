'use strict';

/** Shared static content for Nexord Digital. */

const { EMOJIS } = require('./emojis');

const TERMS = [
  `${EMOJIS.tick} All sales are **final** — no refunds once the product is delivered.`,
  `${EMOJIS.legend} Delivery is **instant** after payment confirmation.`,
  `${EMOJIS.ticket} Keep your **Order Serial** safe — it identifies your ticket.`,
  `${EMOJIS.gems} Pay only through the UPI ID / LTC address shown inside your ticket.`,
  `${EMOJIS.gift} Send a **payment screenshot** inside your ticket to confirm payment.`,
  `${EMOJIS.caution} Chargebacks or fraud = **permanent ban** from Nexord Digital.`,
].join('\n');

/** Fallback local banners when a product has no custom image URL. */
const CATEGORY_BANNERS = {
  Nitro: 'nitro-banner.png',
  Badges: 'badges-banner.png',
  Streaming: 'store-banner.png',
  Gaming: 'store-banner.png',
};

const DEFAULT_CATEGORY = 'store-banner.png';

const PAYMENT_TERMS_IMAGE = 'payment-terms.png';
const STORE_BANNER_IMAGE = 'store-banner.png';
const DEPOSIT_IMAGE = 'deposit-banner.png';
const VERIFY_BANNER_IMAGE = 'verify-banner.png';
const LOGO_IMAGE = 'logo.png';

/** Unicode emoji per free-text category (store directory list style). */
const CATEGORY_EMOJI = {
  Nitro: '⚡',
  Gaming: '⭐',
  Games: '🎮',
  Streaming: '📺',
  Badges: '🏅',
  Premium: '💎',
  Bundles: '🎁',
  Others: '📦',
  Other: '🛒',
  'AI Tools': '🔹',
};
const DEFAULT_CATEGORY_EMOJI = '📦';

/** Emoji for a product category — falls back to 📦 for unknown names. */
function categoryEmoji(name) {
  return CATEGORY_EMOJI[String(name || '').trim()] || DEFAULT_CATEGORY_EMOJI;
}

module.exports = {
  TERMS,
  CATEGORY_BANNERS,
  DEFAULT_CATEGORY,
  PAYMENT_TERMS_IMAGE,
  STORE_BANNER_IMAGE,
  DEPOSIT_IMAGE,
  VERIFY_BANNER_IMAGE,
  LOGO_IMAGE,
  CATEGORY_EMOJI,
  DEFAULT_CATEGORY_EMOJI,
  categoryEmoji,
};
