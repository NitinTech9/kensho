'use strict';
// SessionStart hook: a short index of what is in progress and what the team already knows.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { findRoot, loadConfig, print } = require('./project.js');

try {
  const root = findRoot();
  if (root) {
    const c = loadConfig(root);
    const run = spawnSync(process.execPath, [path.join(__dirname, 'cli.js'), 'status'], { cwd: root, encoding: 'utf8', timeout: 5000 });
    const tickets = (run.stdout || '').trim().split('\n').filter((l) => !/nothing left to do/.test(l)).slice(-5);
    const dir = path.join(root, '.kensho', 'knowledge', 'product');
    const known = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.md') && !f.startsWith('_')) : [];
    const text = [
      `Kensho is set up for ${c.name}. Stack: API ${c.stacks.api || 'none'}, UI ${c.stacks.ui || 'none'}.`,
      ...tickets,
      `Product knowledge in .kensho/knowledge/product/: ${known.length ? known.join(', ') : 'none yet'}. Read the matching file before working on a module.`,
      'Test cases are approved only by the user, never by you.',
    ].join('\n');
    print(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text.slice(0, 2500) } }));
  }
} catch {
  // a missing brief must never stop a session
}
