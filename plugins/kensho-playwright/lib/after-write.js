'use strict';
// PostToolUse hook: tells Claude at once when a test it just wrote breaks a basic rule.
const fs = require('fs');
const path = require('path');
const { find, config, print } = require('./project.js');
const { lint } = require('./lint.js');

let raw = '';
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let found = [];
  let file = '';
  try {
    file = JSON.parse(raw).tool_input.file_path;
    const r = find(path.dirname(file)) || find();
    if (!r || !/\.[cm]?[jt]sx?$/.test(file)) process.exit(0);
    const c = config(r);
    const rel = path.relative(fs.realpathSync(r), fs.realpathSync(file));
    const uses = (l) => c.stacks[l] === 'kensho-playwright';
    const under = (dir) => Boolean(dir) && !path.relative(dir, rel).startsWith('..');
    const mine = ['api', 'ui'].some((l) => uses(l) && under(c.paths[l])) || (uses('ui') && under(c.paths.pages));
    if (mine) found = lint(fs.readFileSync(file, 'utf8'), { now: true, blocked: (c.app || {}).blockedHosts || [] });
  } catch {
    process.exit(0);
  }
  if (!found.length) process.exit(0);
  print(`Fix these in ${file}:\n${found.map((f) => `  line ${f.line}: ${f.message}`).join('\n')}`, 2);
  process.exit(2);
});
