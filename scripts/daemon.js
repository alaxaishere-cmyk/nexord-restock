'use strict';

/**
 * Background process manager for Nexord Digital (zero dependencies).
 *
 *   npm run daemon    → start the bot in the background (terminal stays free)
 *   npm run stop      → stop the background bot
 *   npm run restart   → stop (if running) + start
 *
 * The PID is stored in .bot.pid; logs go to logs/stdout.log.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { getLockOwner, isPidAlive } = require('../src/utils/instanceLock');

const ROOT = path.join(__dirname, '..');
const PID_FILE = path.join(ROOT, '.bot.pid');
const LOG_FILE = path.join(ROOT, 'logs', 'stdout.log');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readPid() {
  try {
    const pid = Number(fs.readFileSync(PID_FILE, 'utf8').trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

const alive = isPidAlive;

function start() {
  // Prefer the singleton owner over a stale or incorrect daemon PID file.
  const lockOwner = getLockOwner();
  if (lockOwner && alive(lockOwner)) {
    fs.writeFileSync(PID_FILE, `${lockOwner}\n`);
    console.log(`✔ Bot already running (PID ${lockOwner}).`);
    console.log('  Stop it first with: npm run stop');
    return 0;
  }

  const pid = readPid();
  if (pid && alive(pid)) {
    console.log(`✔ Bot already running (PID ${pid}).`);
    console.log('  Stop it first with: npm run stop');
    return 0;
  }

  fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  const out = fs.openSync(LOG_FILE, 'a');
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', out, out],
  });
  child.unref();
  fs.writeFileSync(PID_FILE, `${child.pid}\n`);

  console.log('==========================================================');
  console.log('   Nexord Digital — running in the BACKGROUND');
  console.log('==========================================================');
  console.log(`✔ PID      : ${child.pid}`);
  console.log('✔ Logs     : tail -f logs/stdout.log   (full: logs/bot.log)');
  console.log('✔ Stop     : npm run stop');
  console.log('✔ Restart  : npm run restart');
  console.log('✔ Your terminal is free — run any other command now.');
  return 0;
}

async function stop() {
  let pid = readPid();
  if (!pid || !alive(pid)) {
    const lockOwner = getLockOwner();
    if (lockOwner && alive(lockOwner)) {
      pid = lockOwner;
      fs.writeFileSync(PID_FILE, `${pid}\n`);
    }
  }
  if (!pid || !alive(pid)) {
    console.log('• Bot is not running.');
    try {
      fs.unlinkSync(PID_FILE);
    } catch { /* already gone */ }
    return 0;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch { /* raced */ }

  for (let i = 0; i < 25 && alive(pid); i += 1) await sleep(200);
  if (alive(pid)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch { /* raced */ }
  }
  try {
    fs.unlinkSync(PID_FILE);
  } catch { /* already gone */ }

  console.log(`✔ Bot stopped (PID ${pid}).`);
  return 0;
}

async function main() {
  const cmd = (process.argv[2] || 'start').toLowerCase();
  if (cmd === 'start') return start();
  if (cmd === 'stop') return stop();
  if (cmd === 'restart') {
    await stop();
    return start();
  }
  console.error('Usage: node scripts/daemon.js <start|stop|restart>');
  return 1;
}

main()
  .then((code) => process.exit(code || 0))
  .catch((err) => {
    console.error('✖ daemon failed:', err);
    process.exit(1);
  });
