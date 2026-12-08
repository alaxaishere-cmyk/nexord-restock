'use strict';

/**
 * Lightweight file + console logger (zero dependencies).
 * Logs are appended to logs/bot.log for post-mortem debugging on a VPS.
 */

const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');
const LOG_FILE = path.join(LOG_DIR, 'bot.log');

try {
  if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });
} catch {
  /* logging to file is best-effort only */
}

function serialize(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function write(level, args) {
  const line = `[${new Date().toISOString()}] [${level}] ${args.map(serialize).join(' ')}`;
  if (level === 'ERROR') console.error(line);
  else console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, `${line}\n`);
  } catch {
    /* never let logging crash the bot */
  }
}

module.exports = {
  info: (...args) => write('INFO', args),
  warn: (...args) => write('WARN', args),
  error: (...args) => write('ERROR', args),
  debug: (...args) => {
    if (process.env.DEBUG) write('DEBUG', args);
  },
};
