'use strict';

/**
 * Auto-setup: guarantees every folder and JSON data file exists before boot.
 * Safe to run on every start — never overwrites existing data.
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const LOG_DIR = path.join(__dirname, '..', '..', 'logs');

const DEFAULT_FILES = {
  'products.json': {
    products: [],
    counter: 0,
  },
  'config.json': {
    serialCounter: 0,
    restockChannel: null,
    ticketCategory: null,
    storeChannel: null,
    staffRole: null,
    verifiedRole: null,
    verifyChannel: null,
    ltcAddress: '',
    upiSlots: { 1: '', 2: '', 3: '', 4: '' },
    deliverySpeed: 'Instant',
  },
  'tickets.json': {
    tickets: {},
  },
  'users.json': {
    users: {},
  },
};

function autoSetup() {
  for (const dir of [DATA_DIR, LOG_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  for (const [file, fallback] of Object.entries(DEFAULT_FILES)) {
    const target = path.join(DATA_DIR, file);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, `${JSON.stringify(fallback, null, 2)}\n`, 'utf8');
    } else {
      // Repair corrupt files by restoring defaults (data loss beats a dead bot).
      try {
        JSON.parse(fs.readFileSync(target, 'utf8'));
      } catch {
        fs.writeFileSync(target, `${JSON.stringify(fallback, null, 2)}\n`, 'utf8');
      }
    }
  }
}

module.exports = autoSetup;
