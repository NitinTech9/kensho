'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const tempDir = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`)));
// The signing key lives in the home folder, so give the tests their own.
process.env.HOME = process.env.USERPROFILE = tempDir('home');

const PACK = path.join(__dirname, '..', 'plugins', 'kensho-playwright');
const CORE = path.join(__dirname, '..', 'plugins', 'kensho');
const { lint } = require(path.join(PACK, 'lib', 'lint.js'));

const rules = (src, o) => [...new Set(lint(src, o).map((f) => f.rule))];
const inTest = (body) =>
  `test('ABC-1:TC-1 x', async ({ page, request }) => {\n  ${body}\n  expect(r.status()).toBe(200);\n});\n`;

const BAD = {
  only: `test.only('x', async () => { expect(r.status()).toBe(200); });`,
  pause: inTest('await page.pause();'),
  'fixed-wait': inTest('await page.waitForTimeout(500);'),
  'network-idle': inTest(`await page.waitForLoadState('networkidle');`),
  'accepts-5xx': inTest('expect(r.status()).toBe(500);'),
  'loose-status': inTest('expect([200, 404]).toContain(r.status());'),
  secret: inTest(`await login({ password: 'hunter22' });`),
  'blank-skip': inTest('test.skip();'),
  'skipped-test': `test.skip('x', async () => { expect(r.status()).toBe(200); });`,
  'missing-await': inTest(`expect(page.getByRole('button', { name: 'Go' })).toBeVisible();`),
  xpath: inTest(`await page.locator('//div[2]').click();`),
  'no-check': `test('x', async ({ page }) => { await page.goto('/'); });`,
  'check-in-if': inTest('if (rows.length) {\n    expect(rows[0]).toBe(1);\n  }'),
  'trivial-check': inTest('expect(true).toBeTruthy();'),
  'swallowed-check': inTest('try {\n    expect(r.status()).toBe(201);\n  } catch {}'),
  retries: `test.describe.configure({ retries: 10 });\n${inTest('')}`,
};
for (const [rule, src] of Object.entries(BAD))
  test(`finds ${rule}`, () => assert.ok(rules(src).includes(rule), JSON.stringify(rules(src))));

test('finds an action without await', () =>
  assert.deepEqual(rules(inTest(`page.getByRole('link').click();`)), ['missing-await']));

test('finds the other ways to make a test unable to fail', () => {
  const also = {
    'skipped-test': [`test.describe.skip('x', () => {});`, `test.describe.fixme('x', () => {});`],
    'fixed-wait': [inTest('await new Promise((r) => globalThis.setTimeout(r, 5000));')],
    'check-in-if': [
      inTest('rows.length && expect(rows[0]).toBe(1);'),
      inTest('rows.length ? expect(rows[0]).toBe(1) : null;'),
    ],
    'trivial-check': [inTest(`expect('ok').toBe('ok');`), inTest('expect(1).toBe(1);')],
    'loose-status': [
      inTest('expect(status).toBeLessThan(500);'),
      inTest('expect(String(r.status())).toMatch(/200|409/);'),
      inTest('expect(r.ok()).toBe(true);'),
      inTest('expect(r.status()).toBeTruthy();'),
    ],
    'blocked-host': [inTest(`await page.goto('https://Shop.example.com/admin');`)],
  };
  for (const [rule, list] of Object.entries(also))
    for (const src of list) assert.ok(rules(src, { blocked: ['shop.example.com'] }).includes(rule), `${rule}: ${src}`);
});

test('accepts good code', () => {
  const good = [
    inTest(`await expect(page.getByRole('status')).toHaveText('Saved'); // never waitForTimeout(500)`),
    inTest(`test.setTimeout(60_000);`),
    inTest(`test.fail(true, 'DEMO-2: returns 500');`),
    inTest(`test.skip(!process.env.PARTNER_URL, 'needs the partner sandbox');`),
    inTest(`await page.getByLabel('Password').fill(process.env.TEST_PASSWORD!);`),
    inTest(`await request.post('/s', { data: { password: 'wrong-password' } });`),
    inTest(`await request.post('/s', { headers: { token: 'not-a-real-token' } });`),
    inTest(`expect(response.status()).toBe(409);`),
    inTest(`const wait = page.waitForResponse('/x');`),
    inTest(`if (process.env.CI) {\n    console.log('ci');\n  }`),
    inTest(`await\n  expect(page.getByRole('status')).toHaveText('Saved');`),
    inTest(`await Promise.all([\n    page.waitForResponse('/x'),\n    page.getByRole('button').click(),\n  ]);`),
    inTest(
      `await Promise.all([\n    expect(page.getByRole('status')).toBeVisible(),\n    expect(page.getByRole('alert')).toBeHidden(),\n  ]);`,
    ),
    inTest(`await expect(page.getByRole('row')).toHaveText(['Order', '500', 'paid']);`),
    inTest(
      `try {\n    expect(await made.json()).toMatchObject({ id });\n  } finally {\n    await request.delete('/x');\n  }`,
    ),
    `test('ABC-1:TC-2 x', async ({ page }) => {\n  await assertCancelled(page, 7);\n});\n`,
  ];
  for (const g of good) assert.deepEqual(rules(g), [], g);
});

test('the write-time check covers only the clear-cut rules', () => {
  assert.deepEqual(rules(BAD['no-check'], { now: true }), []);
  assert.deepEqual(rules(BAD.only, { now: true }), ['only']);
});

test('the examples in the guides follow the rules and cite their case with the ticket', () => {
  let checked = 0;
  for (const g of ['api', 'ui']) {
    const md = fs.readFileSync(path.join(PACK, 'guides', `${g}.md`), 'utf8');
    for (const [, code] of md.matchAll(/```ts\n([\s\S]*?)```/g)) {
      if (/'explore'/.test(code)) continue;
      checked++;
      assert.deepEqual(rules(code), [], `${g}: ${code.slice(0, 80)}`);
      for (const [, title] of code.matchAll(/\btest\('([^']*)'/g)) assert.match(title, /^ABC-123:TC-\d+ /);
    }
  }
  assert.ok(checked >= 3);
});

/** A project with a stand-in for Playwright that reports whatever `stub-report.json` says. */
function project(app = { baseUrl: 'http://localhost:3100' }) {
  const dir = tempDir('pack');
  const write = (f, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof text === 'string' ? text : JSON.stringify(text));
  };
  write('.kensho/config.json', {
    name: 'Shop',
    stacks: { api: 'kensho-playwright', ui: null },
    paths: { api: 'tests/api', ui: 'tests/ui', pages: 'tests/pages' },
    app,
  });
  write('.kensho/tickets/ABC-1/cases.json', {});
  write('package.json', {});
  write('playwright.config.ts', 'export default {};');
  write('node_modules/@playwright/test/package.json', { version: '1.50.0', engines: { node: '>=18' } });
  write(
    'node_modules/@playwright/test/cli.js',
    `const fs = require('fs');
fs.writeFileSync('stub-args.json', JSON.stringify({ args: process.argv.slice(2), base: process.env.BASE_URL }));
fs.copyFileSync('stub-report.json', process.env.PLAYWRIGHT_JSON_OUTPUT_FILE);`,
  );
  write('tests/support/fixtures.ts', `export { test, expect } from './base';`);
  write('tests/support/base.ts', `export { test, expect } from '@playwright/test';`);
  write('tests/api/a.spec.ts', `import { test, expect } from '../support/fixtures';\n${inTest('')}`);
  const result = (title, status, expectedStatus = 'passed', error) => ({
    title,
    file: 'tests/api/a.spec.ts',
    line: 2,
    tests: [{ status, expectedStatus, results: [{ status: 'x', errors: error ? [{ message: error }] : [] }] }],
  });
  const report = (specs) =>
    write('stub-report.json', {
      suites: [{ title: 'a.spec.ts', specs: [], suites: [{ title: 'Cancel', specs }] }],
      errors: [],
    });
  const cli = (...a) => {
    const r = spawnSync(process.execPath, [path.join(PACK, 'lib', 'cli.js'), ...a], {
      cwd: dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: dir, BASE_URL: 'http://stub.local' },
      encoding: 'utf8',
    });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  const run = () => cli('run', '--ticket', 'ABC-1', '--layer', 'api', 'tests/api/a.spec.ts');
  const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return { dir, write, result, report, cli, run, read };
}

test('run writes a signed record with one result per test, for the address in the config', () => {
  const p = project();
  p.report([
    p.result('ABC-1:TC-1 x', 'expected'),
    p.result('ABC-1:TC-2 known', 'expected', 'failed', 'Expected: 409\nReceived: 200'),
    p.result('ABC-1:TC-3 later', 'skipped', 'skipped'),
  ]);
  const r = p.run();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /1 passed, 0 failed, 1 failed as expected \(known bugs\), 1 skipped/);
  assert.match(r.out, /BASE_URL in the environment is ignored/);
  const stub = p.read('stub-args.json');
  assert.equal(stub.base, 'http://localhost:3100');
  for (const flag of ['--retries=0', '--forbid-only']) assert.ok(stub.args.includes(flag), flag);

  const rec = p.read('.kensho/tickets/ABC-1/run-api.json');
  assert.ok(require(path.join(CORE, 'lib', 'sign.js')).valid(rec), 'the core accepts the signature');
  assert.deepEqual([rec.ticket, rec.layer, rec.target, rec.ok], ['ABC-1', 'api', 'http://localhost:3100', true]);
  assert.deepEqual(
    rec.tests.map((t) => [t.title, t.status]),
    [
      ['Cancel > ABC-1:TC-1 x', 'passed'],
      ['Cancel > ABC-1:TC-2 known', 'expected-failure'],
      ['Cancel > ABC-1:TC-3 later', 'skipped'],
    ],
  );
  // An expected failure says how it failed, so a reviewer can tell the known bug from any other failure.
  assert.deepEqual(
    rec.tests.map((t) => t.error),
    [undefined, 'Expected: 409\nReceived: 200', undefined],
  );
  // What the tests import, and the config, are part of what was run.
  assert.deepEqual(Object.keys(rec.files), [
    'tests/api/a.spec.ts',
    'tests/support/base.ts',
    'tests/support/fixtures.ts',
    'playwright.config.ts',
  ]);
  const { createHash } = require('crypto');
  assert.equal(
    rec.files['tests/api/a.spec.ts'],
    createHash('sha256')
      .update(fs.readFileSync(path.join(p.dir, 'tests/api/a.spec.ts')))
      .digest('hex')
      .slice(0, 16),
  );
});

test('run warns when it follows a change to a file the other layer ran with', () => {
  const p = project();
  p.report([p.result('ABC-1:TC-1 x', 'expected')]);
  p.write('.kensho/tickets/ABC-1/run-ui.json', {
    layer: 'ui',
    files: { 'tests/support/fixtures.ts': '0000000000000000', 'playwright.config.ts': 'x' },
  });
  assert.match(p.run().out, /warning: tests\/support\/fixtures\.ts changed after the last ui run of ABC-1/);
  fs.rmSync(path.join(p.dir, '.kensho/tickets/ABC-1/run-ui.json'));
  assert.doesNotMatch(p.run().out, /warning/);
});

test('run is not green when a test fails, is flaky, or nothing ran', () => {
  const p = project();
  p.report([p.result('ABC-1:TC-1 x', 'expected'), p.result('ABC-1:TC-2 y', 'unexpected')]);
  assert.match(p.run().out, /FAILED Cancel > ABC-1:TC-2 y[\s\S]*not green/);
  assert.equal(p.read('.kensho/tickets/ABC-1/run-api.json').ok, false);
  assert.equal(p.read('.kensho/tickets/ABC-1/run-api.json').tests[1].error, 'x');
  p.report([p.result('ABC-1:TC-1 x', 'flaky')]);
  assert.equal(p.run().code, 1);
  p.report([p.result('ABC-1:TC-1 x', 'skipped', 'skipped')]);
  assert.match(p.run().out, /proves nothing/);
});

test('run refuses before starting: lint errors, a blocked host, or a ticket without cases', () => {
  const p = project({ baseUrl: 'http://localhost:3100', blockedHosts: ['shop.example.com'] });
  p.report([p.result('ABC-1:TC-1 x', 'expected')]);
  const started = () => fs.existsSync(path.join(p.dir, 'stub-args.json'));
  // The rule is broken in a file the test imports, not in the test.
  p.write('tests/support/base.ts', `export const wait = (page) => page.waitForTimeout(500);`);
  assert.match(p.run().out, /tests\/support\/base\.ts:1 error \[fixed-wait\][\s\S]*Nothing was run/);
  p.write('tests/support/base.ts', `export const prod = 'https://shop.example.com';`);
  assert.match(p.run().out, /\[blocked-host\]/);
  p.write('tests/support/base.ts', '');
  assert.match(
    p.cli('run', '--ticket', 'ZZZ-9', '--layer', 'api', 'tests/api/a.spec.ts').out,
    /ZZZ-9 has no test cases/,
  );
  assert.ok(!fs.existsSync(path.join(p.dir, '.kensho/tickets/ZZZ-9')));
  assert.ok(!started());
  const q = project({ baseUrl: 'https://shop.example.com', blockedHosts: ['shop.example.com'] });
  assert.match(q.run().out, /app\.blockedHosts, so nothing was run/);
});

test('the write-time hook checks tests and page objects', () => {
  const p = project();
  p.write('.kensho/config.json', {
    ...p.read('.kensho/config.json'),
    stacks: { api: 'kensho-playwright', ui: 'kensho-playwright' },
  });
  const after = (f, text) => {
    p.write(f, text);
    return spawnSync(process.execPath, [path.join(PACK, 'lib', 'after-write.js')], {
      cwd: p.dir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: p.dir },
      encoding: 'utf8',
      input: JSON.stringify({ tool_input: { file_path: path.join(p.dir, f) } }),
    }).status;
  };
  assert.equal(after('tests/pages/OrdersPage.ts', 'export const open = (page) => page.waitForTimeout(500);'), 2);
  assert.equal(after('tests/ui/a.spec.ts', BAD.pause), 2);
  assert.equal(after('tests/ui/b.spec.ts', inTest('')), 0);
  assert.equal(after('src/app.ts', 'setTimeout(() => {}, 5);'), 0);
});

test('the pack accepts the core version it ships with', () => {
  const manifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, '.claude-plugin', 'plugin.json'), 'utf8'));
  const [major, minor, patch] = manifest(CORE).version.split('.').map(Number);
  const range = manifest(PACK).dependencies.find((d) => d.name === 'kensho').version;
  const want = /^\^(\d+)\.(\d+)\.(\d+)$/.exec(range);
  assert.ok(want, `${range} should be a caret range`);
  // Below 1.0 a caret range holds the minor version fixed: ^0.2.0 does not accept 0.3.0.
  assert.deepEqual(
    [Number(want[1]), Number(want[2])],
    [major, minor],
    `${range} does not accept the core at ${manifest(CORE).version}`,
  );
  assert.ok(patch >= Number(want[3]));
});
