'use strict';

/**
 * Local JSON file database (fs only — no external databases).
 *
 * Every write is atomic (temp file + rename) so a crash mid-write can never
 * corrupt the data. Data is cached in memory and flushed on every update.
 *
 * Files:
 *   products.json — product catalogue + product id counter
 *   config.json   — serial counter, UPI slots, restock channel, etc.
 *   tickets.json  — open ticket/order/deposit channel metadata
 *   users.json    — wallet balances
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');

class JsonStore {
  constructor(filename, fallback) {
    this.filePath = path.join(DATA_DIR, filename);
    this.fallback = fallback;
    this.cache = null;
  }

  /** Read the whole document (cached after first read). */
  load() {
    if (this.cache) return this.cache;
    try {
      this.cache = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      this.cache = JSON.parse(JSON.stringify(this.fallback));
    }
    return this.cache;
  }

  /** Atomically persist the document. */
  save(data) {
    this.cache = data;
    const tmp = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, this.filePath);
    return data;
  }

  /** Read-modify-write helper. `mutator` receives the doc; its return value is returned. */
  update(mutator) {
    const doc = this.load();
    const result = mutator(doc);
    this.save(doc);
    return result;
  }
}

const products = new JsonStore('products.json', { products: [], counter: 0 });
const config = new JsonStore('config.json', {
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
});
const tickets = new JsonStore('tickets.json', { tickets: {} });
const users = new JsonStore('users.json', { users: {} });

/* ------------------------------------------------------------------ serial */

/** Atomically increments and returns the global order serial (NX-0001, NX-0002…). */
function nextSerial() {
  return config.update((cfg) => {
    cfg.serialCounter = (cfg.serialCounter || 0) + 1;
    return cfg.serialCounter;
  });
}

function formatSerial(n) {
  return `NX-${String(n).padStart(4, '0')}`;
}

/** Atomically increments and returns the product id counter (P1, P2…). */
function nextProductId() {
  return products.update((doc) => {
    doc.counter = (doc.counter || 0) + 1;
    return doc.counter;
  });
}

/* ------------------------------------------------------------------ wallet */

function getUser(userId) {
  const doc = users.load();
  if (!doc.users[userId]) doc.users[userId] = { balance: 0 };
  return doc.users[userId];
}

function getBalance(userId) {
  return getUser(userId).balance;
}

function setBalance(userId, amount) {
  return users.update((doc) => {
    if (!doc.users[userId]) doc.users[userId] = { balance: 0 };
    doc.users[userId].balance = Math.max(0, Math.round(amount * 100) / 100);
    return doc.users[userId].balance;
  });
}

function credit(userId, amount) {
  if (!(amount > 0)) throw new Error('Amount must be positive.');
  return users.update((doc) => {
    if (!doc.users[userId]) doc.users[userId] = { balance: 0 };
    doc.users[userId].balance = Math.round((doc.users[userId].balance + amount) * 100) / 100;
    return doc.users[userId].balance;
  });
}

function debit(userId, amount) {
  if (!(amount > 0)) throw new Error('Amount must be positive.');
  return users.update((doc) => {
    if (!doc.users[userId]) doc.users[userId] = { balance: 0 };
    const next = Math.round((doc.users[userId].balance - amount) * 100) / 100;
    if (next < 0) throw new Error('Insufficient balance.');
    doc.users[userId].balance = next;
    return doc.users[userId].balance;
  });
}

/* ------------------------------------------------------------------ tickets */

function addTicket(channelId, entry) {
  return tickets.update((doc) => {
    doc.tickets[channelId] = { createdAt: Date.now(), ...entry };
    return doc.tickets[channelId];
  });
}

function getTicket(channelId) {
  return tickets.load().tickets[channelId] || null;
}

function removeTicket(channelId) {
  return tickets.update((doc) => {
    const existed = Boolean(doc.tickets[channelId]);
    delete doc.tickets[channelId];
    return existed;
  });
}

function markTicketClosed(channelId, reason, name) {
  return tickets.update((doc) => {
    const t = doc.tickets[channelId];
    if (t) {
      t.closedAt = Date.now();
      t.closedReason = reason || 'closed';
      t.archived = true;
      if (name) t.name = name;
    }
    return t || null;
  });
}

function markTicketOpen(channelId) {
  return tickets.update((doc) => {
    const t = doc.tickets[channelId];
    if (t) {
      delete t.closedAt;
      delete t.closedReason;
      delete t.archived;
    }
    return t || null;
  });
}

module.exports = {
  DATA_DIR,
  JsonStore,
  products,
  config,
  tickets,
  users,
  nextSerial,
  formatSerial,
  nextProductId,
  getUser,
  getBalance,
  setBalance,
  credit,
  debit,
  addTicket,
  getTicket,
  removeTicket,
  markTicketClosed,
  markTicketOpen,
};
