'use strict';

/**
 * Event handler — loads every file in src/events/ and registers it on the client.
 * Every listener is wrapped so a single bad event can never crash the bot.
 */

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (entry.name.endsWith('.js')) files.push(full);
  }
  return files;
}

async function loadEvents(client) {
  // A retry or an accidental second bootstrap must not register the same
  // gateway listeners twice on one client.
  if (client.__nexordEventsLoaded) return client.__nexordEventCount || 0;

  const eventsDir = path.join(__dirname, '..', 'events');
  let loaded = 0;

  for (const file of walk(eventsDir)) {
    try {
      delete require.cache[require.resolve(file)];
      const mod = require(file);
      if (!mod?.name || typeof mod.execute !== 'function') {
        logger.warn(`Skipped invalid event file: ${path.relative(process.cwd(), file)}`);
        continue;
      }

      const safeExecute = (...args) => {
        Promise.resolve()
          .then(() => mod.execute(...args))
          .catch((err) => logger.error(`Error in event ${mod.name}`, err));
      };

      if (mod.once) client.once(mod.name, safeExecute);
      else client.on(mod.name, safeExecute);

      loaded += 1;
    } catch (err) {
      logger.error(`Failed to load event ${path.relative(process.cwd(), file)}`, err);
    }
  }

  client.__nexordEventsLoaded = true;
  client.__nexordEventCount = loaded;
  logger.info(`Loaded ${loaded} event listener(s).`);
  return loaded;
}

module.exports = { loadEvents };
