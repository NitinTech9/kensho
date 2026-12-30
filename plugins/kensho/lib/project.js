'use strict';
// Where the user's project keeps its Kensho files, and safe reads and writes to them.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TICKET_RE = /^[A-Z][A-Z0-9]{1,9}-\d+$/;

/** Nearest folder at or above `from` that holds .kensho/config.json, or null. */
function findRoot(from) {
  let dir = path.resolve(from || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, '.kensho', 'config.json'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** Parsed JSON, or null when the file is absent. A file that exists but does not parse throws. */
function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`${file} is not valid JSON: ${e.message}`);
  }
}

/** Write to a temp file, then rename, so an interrupted write never leaves half a file. */
function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Objects merge, anything else is replaced. */
function merge(base, over) {
  if (!over || typeof over !== 'object' || Array.isArray(over)) return over === undefined ? base : over;
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) };
  for (const [k, v] of Object.entries(over)) out[k] = merge(out[k], v);
  return out;
}

/** config.json with config.local.json over it. */
function loadConfig(root) {
  const base = readJson(path.join(root, '.kensho', 'config.json')) || {};
  return merge(base, readJson(path.join(root, '.kensho', 'config.local.json')) || {});
}

function checkTicket(id) {
  if (!TICKET_RE.test(id || '')) throw new Error(`"${id || ''}" is not a ticket id (expected something like ABC-123)`);
  return id;
}

const ticketDir = (root, id) => path.join(root, '.kensho', 'tickets', checkTicket(id));
const ticketFile = (root, id, name) => path.join(ticketDir(root, id), name);

function listTickets(root) {
  try {
    return fs.readdirSync(path.join(root, '.kensho', 'tickets')).filter((d) => TICKET_RE.test(d)).sort();
  } catch {
    return [];
  }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Run fn while holding the ticket's lock. A lock older than 10s belongs to a dead process. */
function withLock(root, id, fn) {
  const lock = ticketFile(root, id, '.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + 3000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let age = 0;
      try {
        age = Date.now() - fs.statSync(lock).mtimeMs;
      } catch {
        continue;
      }
      if (age > 10000) fs.rmSync(lock, { recursive: true, force: true });
      else if (Date.now() > deadline) throw new Error(`${id} is being updated by another process, try again`);
      else sleep(25);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

/** Synchronous, so a following process.exit() cannot cut off output going to a pipe. */
function print(text, fd = 1) {
  const buf = Buffer.from(text.endsWith('\n') ? text : `${text}\n`);
  let at = 0;
  while (at < buf.length) {
    try {
      at += fs.writeSync(fd, buf, at);
    } catch (e) {
      if (e.code !== 'EAGAIN') return;
    }
  }
}

module.exports = { TICKET_RE, findRoot, readJson, writeJson, loadConfig, checkTicket, ticketDir, ticketFile, listTickets, withLock, print };
