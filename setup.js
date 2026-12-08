#!/usr/bin/env node
'use strict';

/**
 * Nexord Digital — One-command automated installer.
 *
 * Run:  npm run setup
 *
 * Steps:
 *   1. Prompts for the Bot Token and Guild ID (readline, no extra deps).
 *   2. Writes the .env file.
 *   3. Runs `npm install`.
 *   4. Registers all slash commands on the guild.
 *   5. Starts the bot (`npm start`).
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const ENV_PATH = path.join(ROOT, '.env');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

let finished = false;
rl.on('close', () => {
  if (!finished) {
    console.error('\n✖ Input closed before setup finished. Run `npm run setup` again.');
    process.exit(1);
  }
});

function ask(question) {
  return new Promise((resolve) => rl.question(question, (answer) => resolve(answer.trim())));
}

function runSync(command, args, label) {
  console.log(`\n\` ${command} ${args.join(' ')} \``);
  const isWin = process.platform === 'win32';
  const bin = isWin && command === 'npm' ? 'npm.cmd' : command;
  const result = spawnSync(bin, args, { stdio: 'inherit', cwd: ROOT, shell: isWin });
  if (result.status !== 0) {
    console.error(`\n✖ ${label} failed (exit code ${result.status}). Fix the error above and re-run \`npm run setup\`.`);
    process.exit(result.status || 1);
  }
  console.log(`✔ ${label} completed.`);
}

async function main() {
  console.log('==========================================================');
  console.log('   Nexord Digital — Automated Setup');
  console.log('==========================================================\n');

  // ---- 1. Bot Token -------------------------------------------------------
  let token = '';
  while (!token) {
    token = await ask('Enter your Bot Token: ');
    if (!token) console.log('  Token cannot be empty. Try again.\n');
  }

  // ---- 2. Guild (server) ID ------------------------------------------------
  let guildId = '';
  while (!/^\d{15,25}$/.test(guildId)) {
    guildId = await ask('Enter your Guild ID: ');
    if (!/^\d{15,25}$/.test(guildId)) {
      console.log('  That does not look like a Discord ID (15-25 digits). Try again.\n');
      guildId = '';
    }
  }

  // ---- 3. Generate .env ---------------------------------------------------
  if (fs.existsSync(ENV_PATH)) {
    const overwrite = (await ask('\n.env already exists. Overwrite it? (y/N): ')).toLowerCase();
    if (overwrite === 'y' || overwrite === 'yes') {
      fs.writeFileSync(ENV_PATH, `TOKEN=${token}\nGUILD_ID=${guildId}\n`, 'utf8');
      console.log('✔ .env overwritten.');
    } else {
      console.log('• Keeping existing .env.');
    }
  } else {
    fs.writeFileSync(ENV_PATH, `TOKEN=${token}\nGUILD_ID=${guildId}\n`, { encoding: 'utf8', mode: 0o600 });
    console.log('✔ .env generated (TOKEN + GUILD_ID).');
  }

  // ---- 4. Install dependencies --------------------------------------------
  finished = true; // prompts are done — stdin can be released safely
  rl.close();
  runSync('npm', ['install'], 'npm install');

  // ---- 5. Register slash commands ----------------------------------------
  runSync('node', ['src/utils/deployCommands.js'], 'Slash command deployment');

  // ---- 6. Start the bot in the BACKGROUND (terminal stays free) --------
  finished = true;
  rl.close();
  console.log('\n🚀 Starting Nexord Digital in the background...\n');
  const result = spawnSync('node', ['scripts/daemon.js', 'start'], { stdio: 'inherit', cwd: ROOT });
  console.log('\n✔ Setup complete. Your terminal is free — bot keeps running.');
  console.log('  • Watch logs : tail -f logs/stdout.log');
  console.log('  • Stop bot   : npm run stop');
  console.log('  • Restart bot: npm run restart');
  process.exit(result.status || 0);
}

main().catch((err) => {
  console.error('\n✖ Setup failed:', err);
  process.exit(1);
}).finally(() => {
  // readline must stay open while `npm start` runs; close only on error paths.
});
