'use strict';
// A pack is installed on its own, so it cannot load code from the core. The helpers here repeat
// the core's on purpose, and the hash and signature must be computed the same way on both sides.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

function find(from) {
  let dir = path.resolve(from || process.env.CLAUDE_PROJECT_DIR || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, '.kensho', 'config.json'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

function root() {
  const r = find(process.cwd()) || find();
  if (!r) throw new Error('this project is not set up for Kensho yet. Run /kensho:setup');
  return r;
}

/** config.json, with app settings from config.local.json over it. */
function config(r) {
  const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const a = read(path.join(r, '.kensho', 'config.json'));
  const b = read(path.join(r, '.kensho', 'config.local.json'));
  return {
    ...a,
    ...b,
    app: { ...a.app, ...b.app },
    paths: { ...a.paths, ...b.paths },
    stacks: { ...a.stacks, ...b.stacks },
  };
}

/** The first 16 characters of a file's SHA-256. */
const hash16 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 16);

/** This computer's Kensho key, created on first use. */
function key() {
  const dir = path.join(os.homedir(), '.config', 'kensho');
  const file = path.join(dir, 'key');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      fs.writeFileSync(file, `${crypto.randomBytes(32).toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  return fs.readFileSync(file, 'utf8').trim();
}

/** Write a record with its signature: an HMAC of the record as JSON, before `sig` is added. */
function writeSigned(file, record) {
  const sig = crypto.createHmac('sha256', key()).update(JSON.stringify(record)).digest('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ ...record, sig }, null, 2)}\n`);
  fs.renameSync(tmp, file);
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

module.exports = { find, root, config, hash16, writeSigned, print };
