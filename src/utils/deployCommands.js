'use strict';

/**
 * Registers all slash commands to a single guild (instant updates, no 1-hour wait).
 * Run:  node src/utils/deployCommands.js   (or `npm run deploy`)
 */

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const { REST, Routes } = require('discord.js');
const logger = require('./logger');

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
  const TOKEN = process.env.TOKEN;
  const GUILD_ID = process.env.GUILD_ID;

  if (!TOKEN || !GUILD_ID) {
    console.error('✖ TOKEN and GUILD_ID must be set in .env (run `npm run setup`).');
    process.exit(1);
  }

  const commandsDir = path.join(__dirname, '..', 'commands');
  const body = [];
  for (const file of walk(commandsDir)) {
    try {
      const mod = require(file);
      if (mod?.data?.toJSON) body.push(mod.data.toJSON());
    } catch (err) {
      console.error(`✖ Failed to load command file ${file}:`, err.message);
      process.exit(1);
    }
  }

  const rest = new REST({ version: '10' }).setToken(TOKEN);
  const me = await rest.get(Routes.user('@me'));

  console.log(`✔ Authenticated as ${me.username} (${me.id}).`);
  console.log(`→ Deploying ${body.length} slash commands to guild ${GUILD_ID}…`);

  await rest.put(Routes.applicationGuildCommands(me.id, GUILD_ID), { body });

  console.log('✔ Slash commands deployed successfully.');
}

// Only run when executed directly (`node src/utils/deployCommands.js`),
// never when the module is required by the bot or the smoke test.
if (require.main === module) {
  main().catch((err) => {
    console.error('✖ Command deployment failed:', err);
    process.exit(1);
  });
}

module.exports = { main };
