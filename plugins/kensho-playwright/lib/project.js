'use strict';
const fs = require('fs');
const path = require('path');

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
  const r = find();
  if (!r) throw new Error('this project is not set up for Kensho yet. Run /kensho:setup');
  return r;
}

/** config.json, with app settings from config.local.json over it. */
function config(r) {
  const read = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
  const a = read(path.join(r, '.kensho', 'config.json'));
  const b = read(path.join(r, '.kensho', 'config.local.json'));
  return { ...a, ...b, app: { ...a.app, ...b.app }, paths: { ...a.paths, ...b.paths }, stacks: { ...a.stacks, ...b.stacks } };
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

module.exports = { find, root, config, print };
