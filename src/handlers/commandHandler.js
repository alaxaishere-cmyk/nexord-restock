'use strict';

/**
 * Command handler — recursively loads every file in src/commands/** into
 * client.commands (keyed by slash command name). Folder = category.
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

async function loadCommands(client) {
  const commandsDir = path.join(__dirname, '..', 'commands');
  let loaded = 0;

  for (const file of walk(commandsDir)) {
    try {
      delete require.cache[require.resolve(file)];
      const mod = require(file);
      if (!mod?.data?.name || typeof mod.execute !== 'function') {
        logger.warn(`Skipped invalid command file: ${path.relative(process.cwd(), file)}`);
        continue;
      }
      client.commands.set(mod.data.name, {
        ...mod,
        category: mod.category || path.basename(path.dirname(file)),
        filePath: file,
      });
      loaded += 1;
    } catch (err) {
      logger.error(`Failed to load command ${path.relative(process.cwd(), file)}`, err);
    }
  }

  logger.info(`Loaded ${loaded} slash command(s).`);
  return loaded;
}

module.exports = { loadCommands };
