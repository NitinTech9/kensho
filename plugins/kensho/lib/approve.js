'use strict';
// UserPromptSubmit hook: the only place an approval is recorded. It reads the message the person
// typed, so nothing Claude or an agent runs can approve a list. The code is the one `kensho review`
// printed, which ties the approval to the exact list that was shown.
const os = require('os');
const { spawnSync } = require('child_process');
const P = require('./project.js');
const state = require('./state.js');
const cases = require('./cases.js');
const analysis = require('./analysis.js');
const fs = require('fs');

const ASK = /^\s*approve\s+([A-Za-z][A-Za-z0-9]{1,9}-\d+)\s+([0-9a-f]{8})\s*$/i;

function person(root) {
  const git = spawnSync('git', ['config', 'user.name'], { cwd: root, encoding: 'utf8', timeout: 3000 });
  return (git.status === 0 && git.stdout.trim()) || os.userInfo().username;
}

function answer(payload) {
  const m = ASK.exec(String(payload.prompt || ''));
  if (!m) return null;
  const root = P.findRoot(payload.cwd);
  if (!root) return null;
  const id = m[1].toUpperCase();
  const no = (why) => `Kensho did NOT record an approval for ${id}: ${why}.`;
  const plan = P.readJson(P.ticketFile(root, id, 'cases.json'));
  if (!plan) return no('it has no test cases yet');
  const md = P.ticketFile(root, id, 'analysis.md');
  const c = cases.check(plan, id, {
    root,
    config: P.loadConfigSafe(root).config,
    seen: state.read(root, id).caseIds,
    flows: fs.existsSync(md) ? analysis.flows(fs.readFileSync(md, 'utf8')) : undefined,
  });
  if (c.errors.length) return no(`the list has problems (${c.errors[0]}). Run: kensho check ${id} cases`);
  if (plan.questions.length)
    return no(
      `${plan.questions.length} question(s) are still open. Answer them, update the cases and empty "questions"`,
    );
  const steps = state.read(root, id).steps;
  for (const k of ['analyze', 'cases']) if ((steps[k] || {}).status !== 'done') return no(`the ${k} step is not done`);
  if (m[2].toLowerCase() !== state.codeOf(plan))
    return no(
      `the code ${m[2]} is not the code of the list as it is now, so the list changed after it was shown. Run "kensho review ${id}", show the user the whole output again and let them approve that`,
    );
  const a = state.approve(root, id, plan, person(root));
  state.rememberIds(
    root,
    id,
    plan.cases.map((x) => x.id),
  );
  return `Kensho recorded the approval: ${id}, ${a.cases} cases, approved by ${a.by}. Any change to the cases cancels it.`;
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let text = null;
  try {
    text = answer(JSON.parse(raw));
  } catch (e) {
    text = `Kensho could not record an approval: ${e.message}`;
  }
  if (text)
    P.print(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } }));
  process.exit(0);
});
