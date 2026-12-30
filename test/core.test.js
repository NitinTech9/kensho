'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const PLUGIN = path.join(__dirname, '..', 'plugins', 'kensho');
const CLI = path.join(PLUGIN, 'lib', 'cli.js');
const GUARD = path.join(PLUGIN, 'lib', 'guard.js');
const T = 'ABC-1';

const tempDir = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));

function project(over = {}, dir = tempDir('kensho')) {
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
  const run = (...a) => {
    const r = spawnSync(process.execPath, [CLI, ...a], { cwd: dir, env, encoding: 'utf8' });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  assert.equal(run('init', '--name', 'Shop', '--api', 'kensho-playwright').code, 0);
  const cfg = path.join(dir, '.kensho', 'config.json');
  fs.writeFileSync(cfg, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfg)), ...over }));
  const put = (name, data) => {
    const f = path.join(dir, '.kensho', 'tickets', T, name);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data));
  };
  const guard = (tool_name, tool_input, more = {}) => {
    const r = spawnSync(process.execPath, [GUARD], { cwd: dir, env, encoding: 'utf8', input: JSON.stringify({ cwd: dir, tool_name, tool_input, ...more }) });
    return r.status === 2 ? 'block' : r.stdout.includes('"ask"') ? 'ask' : 'allow';
  };
  return { dir, run, put, guard };
}

const plan = (over = {}) => ({
  ticket: T,
  summary: 'Cancel an order',
  findings: [],
  questions: [],
  cases: [
    { id: 1, section: 'Cancel', layer: 'ui', text: 'Verify that a manager can cancel order 7.', given: 'a paid order', evidence: [{ kind: 'ticket', ref: 'AC 1' }] },
    { id: 2, section: 'API', layer: 'api', endpoint: 'POST /orders/{id}/cancel', text: 'Verify that cancelling returns 200.', given: 'a paid order', expected: { status: 200, persisted: 'GET shows cancelled' }, evidence: [{ kind: 'source', ref: 'a.js:1' }] },
    { id: 4, section: 'API', layer: 'api', endpoint: 'POST /orders/{id}/cancel', text: 'Verify that a request without sign-in returns 401.', given: 'no session', expected: { status: 401 }, evidence: [{ kind: 'source', ref: 'a.js:2' }] },
  ],
  ...over,
});

test('init creates the files, keeps an existing config and ignores ticket data', () => {
  const p = project();
  assert.ok(fs.existsSync(path.join(p.dir, '.kensho/knowledge/product/_template.md')));
  assert.match(fs.readFileSync(path.join(p.dir, '.gitignore'), 'utf8'), /\.kensho\/tickets\//);
  p.run('init', '--name', 'Other');
  assert.equal(JSON.parse(fs.readFileSync(path.join(p.dir, '.kensho/config.json'))).name, 'Shop');
});

test('a good list passes, and each defect is caught', () => {
  const p = project();
  p.put('cases.json', plan());
  assert.equal(p.run('check', T, 'cases').code, 0);
  const bad = (change, expected) => {
    const x = plan();
    change(x);
    p.put('cases.json', x);
    const r = p.run('check', T, 'cases');
    assert.equal(r.code, 1, expected);
    assert.match(r.out, new RegExp(expected));
  };
  bad((x) => (x.cases[1].id = 1), 'used twice');
  bad((x) => (x.cases[0].evidence = []), 'no evidence');
  bad((x) => (x.cases[1].expected.status = 500), 'is a bug');
  bad((x) => delete x.cases[1].expected.persisted, 'changes data');
  bad((x) => x.cases.pop(), 'not signed in');
  bad((x) => (x.cases[0].text = 'Check it'), 'Verify that');
});

test('a changed list needs a new approval', () => {
  const p = project();
  p.put('cases.json', plan());
  assert.match(p.run('select', T, 'api').out, /nobody has approved/);
  assert.equal(p.run('approve', T).code, 1, 'a name is required');
  assert.equal(p.run('approve', T, '--by', 'Sam').code, 0);
  assert.equal(JSON.parse(p.run('select', T, 'api').out).length, 2);
  const x = plan();
  x.cases[0].text += ' Twice.';
  p.put('cases.json', x);
  assert.match(p.run('select', T, 'api').out, /changed after Sam approved/);
});

test('a list with an open question cannot be approved', () => {
  const p = project();
  p.put('cases.json', plan({ questions: [{ question: 'Who can cancel?' }] }));
  assert.match(p.run('approve', T, '--by', 'Sam').out, /still open/);
});

test('review shows every case and escapes table characters', () => {
  const p = project();
  const x = plan();
  x.cases[0].text = 'Verify that a | b works.';
  p.put('cases.json', x);
  const { out } = p.run('review', T);
  assert.match(out, /a \\\| b/);
  assert.match(out, /Total: 3\*\* \(UI 1, API 2, manual 0\)/);
});

test('automation is done only with a green run of the current files that covers every case', () => {
  const p = project();
  p.put('cases.json', plan());
  p.run('approve', T, '--by', 'Sam');
  const done = () => p.run('step', T, 'api', 'done');
  assert.match(done().out, /no api test run/);
  const spec = path.join(p.dir, 'a.spec.ts');
  const record = (over) => {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(spec)).digest('hex').slice(0, 16);
    p.put('run-api.json', { layer: 'api', ok: true, passed: 1, failed: 0, files: { 'a.spec.ts': sha }, ...over });
  };
  fs.writeFileSync(spec, 'TC-2');
  record({ ok: false, failed: 1 });
  assert.match(done().out, /not green/);
  record();
  assert.match(done().out, /no test covers TC-4/);
  fs.writeFileSync(spec, 'TC-2 TC-4');
  assert.match(done().out, /changed after the last run/);
  record();
  assert.equal(done().code, 0);
});

test('the Jira record prevents duplicates', () => {
  const p = project();
  p.put('cases.json', plan());
  assert.match(p.run('jira', 'claim', T, '1').out, /nobody has approved/);
  p.run('approve', T, '--by', 'Sam');
  assert.match(p.run('jira', 'claim', T, '1').out, /first look up/);
  assert.match(p.run('jira', 'linked', T, 'ABC-50').out, /not matched to a case yet: ABC-50/);
  assert.equal(p.run('jira', 'add', T, '1=ABC-50').code, 0);
  assert.match(p.run('jira', 'claim', T, '1').out, /already ABC-50/);
  assert.equal(p.run('jira', 'claim', T, '2').code, 0);
  assert.match(p.run('jira', 'claim', T, '4').out, /claimed but never recorded/);
  assert.match(p.run('jira', 'add', T, '2=ABC-50').out, /already used by case 1/);
  assert.match(p.run('step', T, 'jira', 'done').out, /not recorded/);
  p.run('jira', 'add', T, '2=ABC-51');
  p.run('jira', 'claim', T, '4');
  p.run('jira', 'add', T, '4=ABC-52');
  assert.equal(p.run('step', T, 'jira', 'done').code, 0);
});

test('an analysis with a missing or unfinished section is not done', () => {
  const p = project();
  const { SECTIONS, RISKS } = require(path.join(PLUGIN, 'lib', 'analysis.js'));
  const md = SECTIONS.map((s) => `## ${s}\n${s === 'Change risks' ? RISKS.join('\n') : 'None'}\n`).join('\n');
  p.put('analysis.md', md);
  assert.equal(p.run('step', T, 'analyze', 'done').code, 0);
  p.put('analysis.md', md.replace('## Messages\nNone', '## Messages\nUNFINISHED'));
  assert.match(p.run('step', T, 'analyze', 'done').out, /not finished/);
  p.put('analysis.md', md.replace('Shared helper', ''));
  assert.match(p.run('check', T, 'analysis').out, /Shared helper/);
});

test('the analysis guide names every section and risk the check requires', () => {
  const { SECTIONS, RISKS } = require(path.join(PLUGIN, 'lib', 'analysis.js'));
  const guide = fs.readFileSync(path.join(PLUGIN, 'guides', 'analysis.md'), 'utf8');
  for (const s of SECTIONS) assert.ok(guide.includes(`\`## ${s}\``), s);
  for (const r of RISKS) assert.ok(guide.includes(`| ${r} |`), r);
});

test('the example in the cases guide passes the check once its question is settled', () => {
  const guide = fs.readFileSync(path.join(PLUGIN, 'guides', 'cases.md'), 'utf8');
  const example = JSON.parse(/```json\n([\s\S]*?)```/.exec(guide)[1]);
  const { errors } = require(path.join(PLUGIN, 'lib', 'cases.js')).check(example, 'ABC-123');
  assert.deepEqual(errors.filter((e) => !/not signed in/.test(e)), []);
});

test('the guard protects secrets', () => {
  const p = project();
  assert.equal(p.guard('Read', { file_path: path.join(p.dir, '.env') }), 'block');
  assert.equal(p.guard('Bash', { command: 'cat .env' }), 'block');
  assert.equal(p.guard('Bash', { command: 'cat .env.example' }), 'allow');
  assert.equal(p.guard('Read', { file_path: path.join(p.dir, 'credentials.ts') }), 'allow');
  assert.equal(p.guard('Bash', { command: "cat > notes.md <<'X'\ncopy .env first\nX" }), 'allow');
  assert.equal(p.guard('Bash', { command: "cat > notes.md <<'X'\nhi\nX\ncat .env" }), 'block');
});

test('the guard keeps product code read only', () => {
  const product = tempDir('product');
  const p = project({ productCode: { paths: [product] } });
  assert.equal(p.guard('Edit', { file_path: path.join(product, 'a.js') }), 'block');
  assert.equal(p.guard('Read', { file_path: path.join(product, 'a.js') }), 'allow');
  assert.equal(p.guard('Bash', { command: `echo x > ${product}/a.js` }), 'block');
  assert.equal(p.guard('Bash', { command: `git -C ${product} checkout main` }), 'block');
  assert.equal(p.guard('Bash', { command: `git -C ${product} log --oneline` }), 'allow');
  assert.equal(p.guard('Bash', { command: `cp ${product}/a.js ./copy.js` }), 'allow');
  assert.equal(p.guard('Write', { file_path: path.join(p.dir, 'tests/a.spec.ts') }), 'allow');
});

test('tests may live inside the product repo', () => {
  const product = tempDir('mono');
  const dir = path.join(product, 'e2e');
  fs.mkdirSync(dir);
  const p = project({ productCode: { paths: [product] } }, dir);
  assert.equal(p.guard('Write', { file_path: path.join(dir, 'tests/a.spec.ts') }), 'allow');
  assert.equal(p.guard('Bash', { command: 'git commit -m x' }), 'allow');
  assert.equal(p.guard('Write', { file_path: path.join(product, 'src/a.js') }), 'block');
});

test('only a person approves, and agents never write to Jira', () => {
  const p = project();
  const agent = { agent_id: 'x', agent_type: 'kensho:automator' };
  assert.equal(p.guard('Bash', { command: `kensho approve ${T} --by Sam` }), 'ask');
  assert.equal(p.guard('Bash', { command: `kensho approve ${T} --by Sam` }, agent), 'block');
  assert.equal(p.guard('Write', { file_path: path.join(p.dir, `.kensho/tickets/${T}/state.json`) }), 'block');
  const rec = `.kensho/tickets/${T}/state.json`;
  assert.equal(p.guard('Bash', { command: `echo {} > ${rec}` }, agent), 'block');
  assert.equal(p.guard('Bash', { command: `rm ${rec}` }, agent), 'block');
  assert.equal(p.guard('Bash', { command: `cat ${rec} 2>/dev/null; ls` }, agent), 'allow');
  assert.equal(p.guard('mcp__atlassian__createJiraIssue', {}, agent), 'block');
  assert.equal(p.guard('mcp__my_jira__addOrEditJiraIssueComment', {}, agent), 'block');
  assert.equal(p.guard('mcp__atlassian__getJiraIssue', {}, agent), 'allow');
  assert.equal(p.guard('mcp__atlassian__createJiraIssue', {}), 'allow');
  p.put('cases.json', plan());
  p.run('step', T, 'jira', 'running');
  assert.equal(p.guard('mcp__atlassian__createJiraIssue', {}), 'block');
  p.run('approve', T, '--by', 'Sam');
  assert.equal(p.guard('mcp__atlassian__createJiraIssue', {}), 'allow');
});

test('blocked hosts are refused, and projects without Kensho are left alone', () => {
  const p = project({ app: { baseUrl: 'http://localhost', blockedHosts: ['shop.example.com'] } });
  assert.equal(p.guard('Bash', { command: 'curl https://shop.example.com/x' }), 'block');
  const other = tempDir('plain');
  const r = spawnSync(process.execPath, [GUARD], {
    cwd: other,
    env: { ...process.env, CLAUDE_PROJECT_DIR: other },
    input: JSON.stringify({ cwd: other, tool_name: 'Bash', tool_input: { command: 'cat .env' } }),
  });
  assert.equal(r.status, 0);
});
