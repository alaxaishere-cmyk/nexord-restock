'use strict';

/**
 * Nexcord — main entry point.
 * Modular discord.js v14 bot built for 24/7 VPS uptime.
 *
 *   npm start
 */

require('dotenv').config();

const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const logger = require('./utils/logger');
const autoSetup = require('./utils/autoSetup');
const { loadCommands } = require('./handlers/commandHandler');
const { loadEvents } = require('./handlers/eventHandler');
const {
  acquireInstanceLock,
  releaseInstanceLock,
  getLockOwner,
} = require('./utils/instanceLock');

let instanceLockHeld = false;
let bootstrapInProgress = false;
let bootstrapCompleted = false;

function releaseLock() {
  if (!instanceLockHeld) return;
  releaseInstanceLock();
  instanceLockHeld = false;
}

process.once('exit', releaseLock);

/* ------------------------------------------------ global error handlers */

process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason);
});
process.on('uncaughtException', (err) => {
  logger.error('Uncaught Exception (bot keeps running):', err);
});
process.on('uncaughtExceptionMonitor', (err) => {
  logger.error('Uncaught Exception (monitor):', err);
});
process.on('warning', (warn) => {
  logger.warn(`Node warning: ${warn.message}`);
});

/* ------------------------------------------------------- login w/ retry */

async function loginWithRetry(client, attempt = 1) {
  try {
    await client.login(process.env.TOKEN);
  } catch (err) {
    logger.error(`Login attempt ${attempt} failed:`, err);
    const delay = Math.min(60_000, 5_000 * attempt);
    logger.info(`Retrying login in ${delay / 1000}s…`);
    setTimeout(() => loginWithRetry(client, attempt + 1), delay);
  }
}

/* ------------------------------------------------------------- bootstrap */

async function bootstrap() {
  if (bootstrapInProgress || bootstrapCompleted) return;
  bootstrapInProgress = true;

  try {
    if (!instanceLockHeld) {
      if (!acquireInstanceLock()) {
        const owner = getLockOwner();
        logger.warn(
          `Another Nexcord instance is already running${owner ? ` (PID ${owner})` : ''}; duplicate start skipped.`
        );
        return;
      }
      instanceLockHeld = true;
    }
    await bootstrapClient();
    bootstrapCompleted = true;
  } finally {
    bootstrapInProgress = false;
  }
}

async function bootstrapClient() {
  // 1. Make sure every data file / folder exists.
  autoSetup();

  if (!process.env.TOKEN) {
    logger.error('Missing TOKEN in .env — run `npm run setup` first.');
    process.exit(1);
  }

  // 2. Create the client.
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers, // welcome messages (member join)
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent, // required for prefix (`!`) commands
    ],
    partials: [Partials.Channel, Partials.Message],
    // Users/roles may be mentioned by default; `everyone` only when a message opts in.
    allowedMentions: { parse: ['users', 'roles'], repliedUser: false },
  });

  client.commands = new Collection();

  // 3. Load commands & events.
  await loadCommands(client);
  await loadEvents(client);

  // 4. Connect (with automatic retry — the bot never gives up).
  await loginWithRetry(client);

  // 5. Graceful shutdown on VPS signals.
  const shutdown = (signal) => {
    logger.info(`${signal} received — shutting down gracefully…`);
    try {
      client.destroy();
    } catch {
      /* ignore */
    }
    releaseLock();
    process.exit(0);
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.error('Fatal bootstrap error:', err);
  // Never hard-crash: retry bootstrap after a pause.
  setTimeout(() => bootstrap().catch(() => process.exit(1)), 10_000);
});
