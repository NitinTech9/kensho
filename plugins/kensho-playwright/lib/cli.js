'use strict';
// The stack pack commands that the Kensho core calls. The contract is in the core's guide: kensho guide packs
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');
const { lint } = require('./lint.js');
const { root, config, hash16, writeSigned, print } = require('./project.js');

const PLUGIN = path.resolve(__dirname, '..');
const LAYERS = ['api', 'ui'];
const HELP = `kensho-playwright: Playwright + TypeScript for Kensho

  kensho-playwright doctor
  kensho-playwright init                       add missing starter files
  kensho-playwright guide api|ui|fix
  kensho-playwright lint <files...>
  kensho-playwright run --ticket <ID> --layer api|ui <files...>`;

/** Playwright as installed in the user's project, or null. */
function playwright(r) {
  try {
    const req = createRequire(path.join(r, 'package.json'));
    const pkg = req.resolve('@playwright/test/package.json');
    return { cli: path.join(path.dirname(pkg), 'cli.js'), ...JSON.parse(fs.readFileSync(pkg, 'utf8')) };
  } catch {
    return null;
  }
}

const nodeMajor = () => Number(process.versions.node.split('.')[0]);
const neededNode = (pw) => Number(((pw && pw.engines && pw.engines.node) || '').replace(/\D*(\d+).*/, '$1')) || 20;

/** Where the tests will point (as the core works it out too), and the blocked host it matches, if any. */
function target(r) {
  const app = config(r).app || {};
  // Only the config decides: an address from the environment would make a run prove something about another system.
  const base = app.baseUrl || '';
  const api = app.apiUrl || base;
  const blocked = (app.blockedHosts || []).find(
    (h) => h && [base, api].some((u) => String(u).toLowerCase().includes(String(h).toLowerCase())),
  );
  return { base, api, blocked };
}

const isSpec = (f) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(f);
const CONFIGS = ['ts', 'js', 'mts', 'mjs'].map((e) => `playwright.config.${e}`);
const blockedHosts = (r) => (config(r).app || {}).blockedHosts || [];

/** The named tests and every project file they import, directly or not. A change to any of them changes what a run proved. */
function withImports(r, rel) {
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of fs
      .readFileSync(path.join(r, f), 'utf8')
      .matchAll(/(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(?\s*)(['"])(\.{1,2}\/[^'"\n]+)\1/g)) {
      const base = path.resolve(r, path.dirname(f), m[2]);
      const hit = ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '/index.ts', '/index.js']
        .map((e) => base + e)
        .find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      const to = hit ? path.relative(r, hit).split(path.sep).join('/') : '..';
      if (!to.startsWith('..') && /\.[cm]?[jt]sx?$/.test(to)) visit(to);
    }
  };
  rel.forEach(visit);
  return [...seen].sort();
}

/** Print what lint finds in these files, and return the number of errors. */
function lintAll(base, files, blocked) {
  let errors = 0;
  for (const f of files) {
    for (const x of lint(fs.readFileSync(path.resolve(base, f), 'utf8'), { spec: isSpec(f), blocked })) {
      if (x.level === 'error') errors++;
      print(`${f}:${x.line} ${x.level} [${x.rule}] ${x.message}`);
    }
  }
  return errors;
}

const cmds = {
  doctor() {
    const r = root();
    const pw = playwright(r);
    const checks = [
      [
        Boolean(pw),
        pw
          ? `Playwright ${pw.version}`
          : 'Playwright is not installed. Run: npm install -D @playwright/test && npx playwright install chromium',
      ],
      [nodeMajor() >= neededNode(pw), `Node ${process.versions.node} (Playwright needs ${neededNode(pw)} or later)`],
      [
        CONFIGS.some((f) => fs.existsSync(path.join(r, f))),
        'playwright.config file (kensho-playwright init creates one)',
      ],
    ];
    for (const [ok, text] of checks) print(`${ok ? 'ok     ' : 'PROBLEM'} ${text}`);
    if (checks.some(([ok]) => !ok)) process.exit(1);
  },

  init() {
    const r = root();
    const from = path.join(PLUGIN, 'templates');
    const t = target(r);
    const hasConfig = CONFIGS.some((f) => fs.existsSync(path.join(r, f)));
    if (hasConfig) print('This project already has a Playwright config, so no starter files were added.');
    else {
      for (const f of ['playwright.config.ts', 'env.example', 'tests/auth.setup.ts', 'tests/support/fixtures.ts']) {
        const to = path.join(r, f === 'env.example' ? '.env.example' : f);
        if (fs.existsSync(to)) {
          print(`kept    ${path.relative(r, to)}`);
          continue;
        }
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.copyFileSync(path.join(from, f), to);
        if (f === 'playwright.config.ts' && t.base)
          fs.writeFileSync(
            to,
            fs
              .readFileSync(to, 'utf8')
              .replace("'http://localhost:3000'", () => JSON.stringify(t.base).replace(/"/g, "'")),
          );
        print(`created ${path.relative(r, to)}`);
      }
      const gi = path.join(r, '.gitignore');
      const have = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
      const add = ['node_modules/', 'test-results/', 'playwright-report/', '.auth/', '.env'].filter(
        (l) => !have.split('\n').includes(l),
      );
      if (add.length)
        fs.appendFileSync(gi, `${have && !have.endsWith('\n') ? '\n' : ''}# Playwright\n${add.join('\n')}\n`);
    }
    if (!fs.existsSync(path.join(r, 'package.json'))) print('next: npm init -y');
    if (!playwright(r)) print('next: npm install -D @playwright/test && npx playwright install chromium');
    print(
      'next: if the app has sign-in, the user copies the example environment file to .env and fills in a test user themselves',
    );
  },

  guide([name]) {
    if (![...LAYERS, 'fix'].includes(name)) throw new Error('guide must be api, ui or fix');
    print(fs.readFileSync(path.join(PLUGIN, 'guides', `${name}.md`), 'utf8'));
  },

  lint(files) {
    if (!files.length) throw new Error('usage: kensho-playwright lint <files...>');
    const errors = lintAll(process.cwd(), files, blockedHosts(root()));
    if (errors) throw new Error(`${errors} error(s) to fix`);
    print(`ok: ${files.length} file(s) checked`);
  },

  run(files, flags) {
    const r = root();
    const { ticket, layer } = flags;
    const { pw, t, rel } = runnable(r, files, flags);

    // A file that breaks a rule can pass without proving anything, so it is not run at all.
    const code = withImports(r, rel);
    const errors = lintAll(r, code, blockedHosts(r));
    if (errors) throw new Error(`${errors} lint error(s) to fix first. Nothing was run`);

    const rec = play(r, pw, t, rel);
    const hashed = [...code, ...CONFIGS.filter((f) => fs.existsSync(path.join(r, f)))];
    writeSigned(path.join(r, '.kensho', 'tickets', ticket, `run-${layer}.json`), {
      ticket,
      layer,
      at: new Date().toISOString(),
      target: layer === 'api' ? t.api : t.base,
      ...rec,
      files: Object.fromEntries(hashed.map((f) => [f, hash16(path.join(r, f))])),
    });

    print(
      `${rec.passed} passed, ${rec.failed} failed, ${rec.expectedFailures} failed as expected (known bugs), ${rec.skipped} skipped`,
    );
    for (const other of LAYERS.filter((l) => l !== layer)) warnIfOutdated(r, ticket, other);
    for (const f of rec.failures) print(`\nFAILED ${f.test}\n  ${f.file}\n  ${f.error.split('\n').join('\n  ')}`);
    if (!rec.ok)
      throw new Error(rec.failures.length ? 'the run is not green' : 'no test passed, so this run proves nothing');
  },
};

/** What a run needs, or an error that says what is missing: { pw, t, rel }. */
function runnable(r, files, { ticket, layer }) {
  if (!/^[A-Z][A-Z0-9]{1,9}-\d+$/.test(ticket || '') || !LAYERS.includes(layer) || !files.length)
    throw new Error('usage: kensho-playwright run --ticket <ID> --layer api|ui <files...>');
  if (!fs.existsSync(path.join(r, '.kensho', 'tickets', ticket, 'cases.json')))
    throw new Error(`${ticket} has no test cases, so a run would prove nothing. Run /kensho:cases ${ticket}`);
  const pw = playwright(r);
  if (!pw) throw new Error('Playwright is not installed. Run: kensho-playwright doctor');
  if (nodeMajor() < neededNode(pw))
    throw new Error(`Playwright ${pw.version} needs Node ${neededNode(pw)} or later, this is ${process.versions.node}`);
  const t = target(r);
  if (t.blocked) throw new Error(`${t.blocked} is listed in app.blockedHosts, so nothing was run`);
  for (const k of ['BASE_URL', 'API_URL'])
    if (process.env[k] && process.env[k] !== (k === 'API_URL' ? t.api : t.base))
      print(
        `note: ${k} in the environment is ignored. The address comes from app in .kensho/config.json (config.local.json for this computer only)`,
      );
  const rel = files.map((f) => path.relative(r, path.resolve(f)).split(path.sep).join('/'));
  for (const f of rel)
    if (f.startsWith('..') || !fs.existsSync(path.join(r, f))) throw new Error(`${f} is not a file in this project`);
  return { pw, t, rel };
}

/** Run Playwright on the files and return what goes in the run record. */
function play(r, pw, t, rel) {
  const out = path.join(os.tmpdir(), `kensho-${process.pid}-${Date.now()}.json`);
  const filters = rel.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const p = spawnSync(
    process.execPath,
    [pw.cli, 'test', ...filters, '--reporter=json', '--retries=0', '--forbid-only'],
    {
      cwd: r,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: { ...process.env, BASE_URL: t.base, API_URL: t.api, PLAYWRIGHT_JSON_OUTPUT_FILE: out },
    },
  );
  let report = null;
  try {
    report = JSON.parse(fs.readFileSync(out, 'utf8'));
  } catch {
    // no report: the run never started, and its output says why
  }
  fs.rmSync(out, { force: true });
  const rec = summarise(report, rel, r);
  if (!report) rec.failures.push({ test: 'the run did not start', file: '', error: tidy(`${p.stderr}\n${p.stdout}`) });
  const green = p.status === 0 && rec.failed === 0 && rec.flaky === 0;
  rec.ok = Boolean(report) && green && rec.passed + rec.expectedFailures > 0;
  return rec;
}

/** The tests of one layer share fixtures and helpers with the other. Changing one makes the other layer's run out of date. */
function warnIfOutdated(r, ticket, layer) {
  let old = null;
  try {
    old = JSON.parse(fs.readFileSync(path.join(r, '.kensho', 'tickets', ticket, `run-${layer}.json`), 'utf8')).files;
  } catch {
    return;
  }
  const changed = Object.keys(old || {}).find(
    (f) => !fs.existsSync(path.join(r, f)) || hash16(path.join(r, f)) !== old[f],
  );
  if (changed)
    print(
      `warning: ${changed} changed after the last ${layer} run of ${ticket}, so that run no longer counts. Say so in your report: the ${layer} tests must be run again`,
    );
}

// The colour codes Playwright puts in its messages.
// eslint-disable-next-line no-control-regex
const COLOUR = /\u001b\[[0-9;]*m/g;
const tidy = (s) =>
  String(s || '')
    .replace(COLOUR, '')
    .trim()
    .split('\n')
    .slice(0, 25)
    .join('\n');

/** Counts and one result per test for the named files. Sign-in and other setup tests only count when they fail. */
function summarise(report, rel, r) {
  const rec = { ok: false, passed: 0, failed: 0, flaky: 0, skipped: 0, expectedFailures: 0, failures: [], tests: [] };
  if (!report) return rec;
  const base = (report.config && report.config.rootDir) || r;
  const count = {
    passed: 'passed',
    failed: 'failed',
    flaky: 'flaky',
    skipped: 'skipped',
    'expected-failure': 'expectedFailures',
  };
  const visit = (suite, trail) => {
    for (const spec of suite.specs || []) {
      const file = path.relative(fs.realpathSync(r), path.resolve(base, spec.file)).split(path.sep).join('/');
      const title = [...trail, spec.title].join(' > ');
      for (const t of spec.tests) {
        const last = t.results[t.results.length - 1] || {};
        // "expected" covers both a pass and a test marked test.fail() that did fail.
        const status =
          { unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' }[t.status] ||
          (t.expectedStatus === 'failed' ? 'expected-failure' : 'passed');
        const error = tidy((last.errors || []).map((e) => e.message).join('\n') || last.status);
        if (status === 'failed') rec.failures.push({ test: title, file: `${file}:${spec.line}`, error });
        if (status !== 'failed' && !rel.includes(file)) continue;
        rec[count[status]]++;
        // How a test failed matters as much when the failure was expected: it must fail for the known bug's reason, not any reason.
        if (rel.includes(file))
          rec.tests.push({
            title,
            file,
            status,
            ...(['failed', 'expected-failure'].includes(status) ? { error } : {}),
          });
      }
    }
    for (const s of suite.suites || []) visit(s, [...trail, s.title]);
  };
  for (const s of report.suites || []) visit(s, []);
  for (const e of report.errors || []) {
    rec.failed++;
    rec.failures.push({
      test: 'loading the tests',
      file: e.location ? `${e.location.file}:${e.location.line}` : '',
      error: tidy(e.message),
    });
  }
  return rec;
}

try {
  const [cmd, ...more] = process.argv.slice(2);
  const flags = {};
  const rest = [];
  for (let i = 0; i < more.length; i++) {
    if (more[i].startsWith('--')) flags[more[i].slice(2)] = more[++i];
    else rest.push(more[i]);
  }
  if (!cmd || /^(help|--help|-h)$/.test(cmd)) print(HELP);
  else if (!Object.prototype.hasOwnProperty.call(cmds, cmd)) throw new Error(`unknown command "${cmd}"`);
  else cmds[cmd](rest, flags);
} catch (e) {
  print(`kensho-playwright: ${e.message}`, 2);
  process.exit(1);
}
