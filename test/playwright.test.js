'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const PACK = path.join(__dirname, '..', 'plugins', 'kensho-playwright');
const { lint } = require(path.join(PACK, 'lib', 'lint.js'));

const rules = (src, o) => [...new Set(lint(src, o).map((f) => f.rule))];
const inTest = (body) => `test('TC-1 x', async ({ page, request }) => {\n  ${body}\n  expect(1).toBe(1);\n});\n`;

const BAD = {
  only: `test.only('x', async () => { expect(1).toBe(1); });`,
  pause: inTest('await page.pause();'),
  'fixed-wait': inTest('await page.waitForTimeout(500);'),
  'network-idle': inTest(`await page.waitForLoadState('networkidle');`),
  'accepts-5xx': inTest('expect(r.status()).toBe(500);'),
  'loose-status': inTest('expect([200, 404]).toContain(r.status());'),
  secret: inTest(`await login({ password: 'hunter22' });`),
  'blank-skip': inTest('test.skip();'),
  'skipped-test': `test.skip('x', async () => { expect(1).toBe(1); });`,
  'missing-await': inTest(`expect(page.getByRole('button', { name: 'Go' })).toBeVisible();`),
  xpath: inTest(`await page.locator('//div[2]').click();`),
  'no-check': `test('x', async ({ page }) => { await page.goto('/'); });`,
  'check-in-if': inTest('if (rows.length) {\n    expect(rows[0]).toBe(1);\n  }'),
};
for (const [rule, src] of Object.entries(BAD)) test(`finds ${rule}`, () => assert.ok(rules(src).includes(rule), JSON.stringify(rules(src))));

test('finds an action without await', () => assert.deepEqual(rules(inTest(`page.getByRole('link').click();`)), ['missing-await']));

test('accepts good code', () => {
  const good = [
    inTest(`await expect(page.getByRole('status')).toHaveText('Saved'); // never waitForTimeout(500)`),
    inTest(`test.setTimeout(60_000);`),
    inTest(`test.fail(true, 'DEMO-2: returns 500');`),
    inTest(`test.skip(!process.env.PARTNER_URL, 'needs the partner sandbox');`),
    inTest(`await page.getByLabel('Password').fill(process.env.TEST_PASSWORD!);`),
    inTest(`await request.post('/s', { data: { password: 'wrong-password' } });`),
    inTest(`expect(response.status()).toBe(409);`),
    inTest(`const wait = page.waitForResponse('/x');`),
    inTest(`if (process.env.CI) {\n    console.log('ci');\n  }`),
  ];
  for (const g of good) assert.deepEqual(rules(g), [], g);
});

test('the write-time check covers only the clear-cut rules', () => {
  assert.deepEqual(rules(BAD['no-check'], { now: true }), []);
  assert.deepEqual(rules(BAD.only, { now: true }), ['only']);
});

test('the examples in the guides follow the rules', () => {
  let checked = 0;
  for (const g of ['api', 'ui']) {
    const md = fs.readFileSync(path.join(PACK, 'guides', `${g}.md`), 'utf8');
    for (const [, code] of md.matchAll(/```ts\n([\s\S]*?)```/g)) {
      if (/'explore'/.test(code)) continue;
      checked++;
      assert.deepEqual(rules(code), [], `${g}: ${code.slice(0, 80)}`);
    }
  }
  assert.ok(checked >= 3);
});
