'use strict';

/**
 * Live USD → INR rate for the store directory's FX line.
 * Cached in memory for 6h; failures back off for 2 minutes and keep the
 * last known rate (starts at the static fallback).
 */

const FALLBACK_RATE = 104.8;
const TTL_MS = 6 * 60 * 60 * 1000; // success → re-fetch after 6h
const RETRY_MS = 2 * 60 * 1000; // failure → retry after 2min
const TIMEOUT_MS = 3500;

let rate = FALLBACK_RATE;
let nextFetchAt = 0;

/** @returns {Promise<number>} USD→INR rate (never throws). */
async function getUsdInr() {
  if (Date.now() < nextFetchAt) return rate;

  let timer = null;
  try {
    const ctl = new AbortController();
    timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const inr = data && data.rates && data.rates.INR;
    if (typeof inr !== 'number' || !(inr > 0)) throw new Error('bad rate payload');
    rate = inr;
    nextFetchAt = Date.now() + TTL_MS;
  } catch (_) {
    nextFetchAt = Date.now() + RETRY_MS;
  } finally {
    if (timer) clearTimeout(timer);
  }
  return rate;
}

module.exports = { getUsdInr, FALLBACK_RATE };
