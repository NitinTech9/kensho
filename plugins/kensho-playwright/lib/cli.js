'use strict';
// The stack pack commands that the Kensho core calls. The contract is in the core's guide: kensho guide packs
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');
const { lint } = require('./lint.js');
const { root, config, print } = require('./project.js');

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

/** Where the tests will point, and the blocked host it matches, if any. */
function target(r) {
  const app = config(r).app || {};
  const base = process.env.BASE_URL || app.baseUrl;
  const api = process.env.API_URL || app.apiUrl || base;
  const blocked = (app.blockedHosts || []).find((h) => h && [base, api].some((u) => String(u).toLowerCase().includes(String(h).toLowerCase())));
  return { base, api, blocked };
}

const isSpec = (f) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(f);

const cmds = {
  doctor() {
    const r = root();
    const pw = playwright(r);
    const configs = ['ts', 'js', 'mts', 'mjs'].map((e) => `playwright.config.${e}`);
    const checks = [
      [Boolean(pw), pw ? `Playwright ${pw.version}` : 'Playwright is not installed. Run: npm install -D @playwright/test && npx playwright install chromium'],
      [nodeMajor() >= neededNode(pw), `Node ${process.versions.node} (Playwright needs ${neededNode(pw)} or later)`],
      [configs.some((f) => fs.existsSync(path.join(r, f))), 'playwright.config file (kensho-playwright init creates one)'],
    ];
    for (const [ok, text] of checks) print(`${ok ? 'ok     ' : 'PROBLEM'} ${text}`);
    if (checks.some(([ok]) => !ok)) process.exit(1);
  },

  init() {
    const r = root();
    const from = path.join(PLUGIN, 'templates');
    const t = target(r);
    const hasConfig = ['ts', 'js', 'mts', 'mjs'].some((e) => fs.existsSync(path.join(r, `playwright.config.${e}`)));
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
        if (f === 'playwright.config.ts' && t.base) fs.writeFileSync(to, fs.readFileSync(to, 'utf8').replace("'http://localhost:3000'", () => JSON.stringify(t.base).replace(/"/g, "'")));
        print(`created ${path.relative(r, to)}`);
      }
      const gi = path.join(r, '.gitignore');
      const have = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
      const add = ['node_modules/', 'test-results/', 'playwright-report/', '.auth/', '.env'].filter((l) => !have.split('\n').includes(l));
      if (add.length) fs.appendFileSync(gi, `${have && !have.endsWith('\n') ? '\n' : ''}# Playwright\n${add.join('\n')}\n`);
    }
    if (!fs.existsSync(path.join(r, 'package.json'))) print('next: npm init -y');
    if (!playwright(r)) print('next: npm install -D @playwright/test && npx playwright install chromium');
    print('next: copy the example environment file to .env and fill in a test user, if the app has sign-in');
  },

  guide([name]) {
    if (![...LAYERS, 'fix'].includes(name)) throw new Error('guide must be api, ui or fix');
    print(fs.readFileSync(path.join(PLUGIN, 'guides', `${name}.md`), 'utf8'));
  },

  lint(files) {
    if (!files.length) throw new Error('usage: kensho-playwright lint <files...>');
    let errors = 0;
    for (const f of files) {
      for (const x of lint(fs.readFileSync(f, 'utf8'), { spec: isSpec(f) })) {
        if (x.level === 'error') errors++;
        print(`${f}:${x.line} ${x.level} [${x.rule}] ${x.message}`);
      }
    }
    if (errors) throw new Error(`${errors} error(s) to fix`);
    print(`ok: ${files.length} file(s) checked`);
  },

  run(files, flags) {
    const r = root();
    const { ticket, layer } = flags;
    if (!/^[A-Z][A-Z0-9]{1,9}-\d+$/.test(ticket || '') || !LAYERS.includes(layer) || !files.length) throw new Error('usage: kensho-playwright run --ticket <ID> --layer api|ui <files...>');
    const pw = playwright(r);
    if (!pw) throw new Error('Playwright is not installed. Run: kensho-playwright doctor');
    if (nodeMajor() < neededNode(pw)) throw new Error(`Playwright ${pw.version} needs Node ${neededNode(pw)} or later, this is ${process.versions.node}`);
    const t = target(r);
    if (t.blocked) throw new Error(`${t.blocked} is listed in app.blockedHosts, so nothing was run`);
    const rel = files.map((f) => path.relative(r, path.resolve(f)).split(path.sep).join('/'));
    for (const f of rel) if (f.startsWith('..') || !fs.existsSync(path.join(r, f))) throw new Error(`${f} is not a file in this project`);

    const out = path.join(os.tmpdir(), `kensho-${process.pid}-${Date.now()}.json`);
    const filters = rel.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const p = spawnSync(process.execPath, [pw.cli, 'test', ...filters, '--reporter=json'], {
      cwd: r,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      env: { ...process.env, BASE_URL: t.base || '', API_URL: t.api || '', PLAYWRIGHT_JSON_OUTPUT_FILE: out },
    });
    let report = null;
    try {
      report = JSON.parse(fs.readFileSync(out, 'utf8'));
    } catch {
      // no report: the run never started, and its output says why
    }
    fs.rmSync(out, { force: true });
    const rec = summarise(report, rel, r);
    if (!report) rec.failures.push({ test: 'the run did not start', file: '', error: tidy(`${p.stderr}\n${p.stdout}`) });
    rec.ok = Boolean(report) && p.status === 0 && rec.failed === 0 && rec.passed > 0;
    const files16 = Object.fromEntries(rel.map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(r, f))).digest('hex').slice(0, 16)]));
    const file = path.join(r, '.kensho', 'tickets', ticket, `run-${layer}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ layer, at: new Date().toISOString(), target: layer === 'api' ? t.api : t.base, ...rec, files: files16 }, null, 2)}\n`);

    print(`${rec.passed} passed, ${rec.failed} failed, ${rec.flaky} flaky, ${rec.skipped} skipped`);
    for (const f of rec.failures) print(`\nFAILED ${f.test}\n  ${f.file}\n  ${f.error.split('\n').join('\n  ')}`);
    if (!rec.ok) throw new Error(rec.failures.length ? 'the run is not green' : 'no test passed, so this run proves nothing');
  },
};

// eslint-disable-next-line no-control-regex
const tidy = (s) => String(s || '').replace(/\u001b\[[0-9;]*m/g, '').trim().split('\n').slice(0, 25).join('\n');

/** Counts for the named files. Sign-in and other setup tests only count when they fail. */
function summarise(report, rel, r) {
  const rec = { ok: false, passed: 0, failed: 0, flaky: 0, skipped: 0, failures: [] };
  if (!report) return rec;
  const base = (report.config && report.config.rootDir) || r;
  const visit = (suite, trail) => {
    for (const spec of suite.specs || []) {
      const file = path.relative(fs.realpathSync(r), path.resolve(base, spec.file)).split(path.sep).join('/');
      for (const t of spec.tests) {
        if (t.status === 'unexpected') {
          const last = t.results[t.results.length - 1] || {};
          rec.failed++;
          rec.failures.push({ test: [...trail, spec.title].join(' > '), file: `${file}:${spec.line}`, error: tidy((last.errors || []).map((e) => e.message).join('\n') || last.status) });
        } else if (rel.includes(file)) {
          if (t.status === 'skipped') rec.skipped++;
          else rec.passed++;
          if (t.status === 'flaky') rec.flaky++;
        }
      }
    }
    for (const s of suite.suites || []) visit(s, [...trail, s.title]);
  };
  for (const s of report.suites || []) visit(s, []);
  for (const e of report.errors || []) {
    rec.failed++;
    rec.failures.push({ test: 'loading the tests', file: e.location ? `${e.location.file}:${e.location.line}` : '', error: tidy(e.message) });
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
