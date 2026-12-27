'use strict';

/**
 * Smoke test — loads every module and both handlers without connecting to
 * Discord. Run: `npm run check`
 */

const fs = require('fs');
const path = require('path');
const { Collection } = require('discord.js');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

async function main() {
  let failures = 0;

  // 1. Require every source file (skip the entry point — it boots the bot).
  for (const file of walk(SRC)) {
    if (file === path.join(SRC, 'index.js')) continue;
    try {
      require(file);
    } catch (err) {
      failures += 1;
      console.error(`✖ LOAD FAIL ${path.relative(ROOT, file)}\n   ${err.stack}`);
    }
  }

  // 2. Load commands into a mock client.
  const client = { commands: new Collection(), on() {}, once() {} };
  try {
    const { loadCommands } = require(path.join(SRC, 'handlers', 'commandHandler'));
    const count = await loadCommands(client);
    console.log(`✔ commands loaded: ${count}`);
    if (count < 10) {
      failures += 1;
      console.error('✖ expected at least 10 commands');
    }
    for (const [name, cmd] of client.commands) {
      if (typeof cmd.execute !== 'function') {
        failures += 1;
        console.error(`✖ /${name} has no execute()`);
      }
      if (cmd.category === 'Admin' && !cmd.data.default_member_permissions) {
        console.warn(`⚠ /${name} is admin-category but has no permission gate`);
      }
    }
  } catch (err) {
    failures += 1;
    console.error('✖ command handler failed', err);
  }

  // 3. Load events into the mock client.
  try {
    const { loadEvents } = require(path.join(SRC, 'handlers', 'eventHandler'));
    const count = await loadEvents(client);
    console.log(`✔ events loaded: ${count}`);
    if (count < 3) {
      failures += 1;
      console.error('✖ expected at least 3 events');
    }
  } catch (err) {
    failures += 1;
    console.error('✖ event handler failed', err);
  }

  // 4. Assets present?
  const assetsDir = path.join(SRC, 'assets');
  const expected = ['store-banner.png', 'nitro-banner.png', 'badges-banner.png', 'payment-terms.png', 'deposit-banner.png', 'nexcord-ticket-banner.png'];
  for (const name of expected) {
    if (!fs.existsSync(path.join(assetsDir, name))) {
      failures += 1;
      console.error(`✖ missing asset: src/assets/${name}`);
    }
  }
  console.log(`✔ assets checked: ${expected.length}`);

  if (failures) {
    console.error(`\n✖ ${failures} failure(s).`);
    process.exit(1);
  }
  console.log('\n✔ All checks passed.');
  process.exit(0);
}

main().catch((err) => {
  console.error('✖ check crashed:', err);
  process.exit(1);
});
