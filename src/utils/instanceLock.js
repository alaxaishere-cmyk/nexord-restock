'use strict';

/**
 * Cross-process singleton lock for the bot entry point.
 *
 * The daemon and `npm start` can both be used accidentally on a VPS. A lock
 * file prevents two processes from logging in with the same token and sending
 * every interaction/message twice. Stale locks are recovered after a crash.
 */

const fs = require('fs');
const path = require('path');

const LOCK_FILE = path.join(__dirname, '..', '..', '.bot.instance.lock');

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM means the process exists but this user cannot signal it.
    return err.code === 'EPERM';
  }
}

function readRaw(lockFile) {
  try {
    return fs.readFileSync(lockFile, 'utf8');
  } catch {
    return null;
  }
}

function parseOwner(raw) {
  if (!raw) return null;
  const pid = Number(raw.trim().split(/\s+/)[0]);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

function getLockOwner(lockFile = LOCK_FILE) {
  return parseOwner(readRaw(lockFile));
}

/** Acquire the lock, returning false when another live process owns it. */
function acquireInstanceLock(lockFile = LOCK_FILE) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let fd;
    try {
      fd = fs.openSync(lockFile, 'wx');
      fs.writeFileSync(fd, `${process.pid}\n`, 'utf8');
      fs.closeSync(fd);
      return true;
    } catch (err) {
      if (fd !== undefined) {
        try { fs.closeSync(fd); } catch { /* already closed */ }
        try { fs.unlinkSync(lockFile); } catch { /* best effort */ }
      }
      if (err.code !== 'EEXIST') throw err;

      const before = readRaw(lockFile);
      const owner = parseOwner(before);
      if (owner && isPidAlive(owner)) return false;

      // Do not remove a new lock created by another process while recovering.
      if (before !== null && readRaw(lockFile) === before) {
        try {
          fs.unlinkSync(lockFile);
        } catch (unlinkError) {
          if (unlinkError.code !== 'ENOENT') throw unlinkError;
        }
      }
    }
  }
  return false;
}

/** Release only a lock owned by this process. */
function releaseInstanceLock(lockFile = LOCK_FILE) {
  if (getLockOwner(lockFile) !== process.pid) return false;
  try {
    fs.unlinkSync(lockFile);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  LOCK_FILE,
  acquireInstanceLock,
  releaseInstanceLock,
  getLockOwner,
  isPidAlive,
};
