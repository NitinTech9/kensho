'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const P = require('./project.js');
const state = require('./state.js');
const cases = require('./cases.js');
const analysis = require('./analysis.js');
const ledger = require('./ledger.js');
const sign = require('./sign.js');

const PLUGIN = path.resolve(__dirname, '..');
const PACK_RE = /^kensho-[a-z0-9-]+$/;

function guides() {
  return fs
    .readdirSync(path.join(PLUGIN, 'guides'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => f.slice(0, -3))
    .sort();
}

const help = () => `kensho: the script behind the /kensho: commands

Project
  kensho init --name <project> [--api <pack>] [--ui <pack>] [--jira-site <host>] [--jira-project <KEY>]
  kensho doctor                          check the setup
  kensho config                          print the merged config
  kensho guide <name>                    print a guide (${guides().join(', ')})

Tickets
  kensho status [<ticket>]               progress and the next step
  kensho step <ticket> <step> <status> [--note "..."]
  kensho redo <ticket> <step>            clear a step, every later one, and what they proved
  kensho check <ticket> ticket|analysis|cases
  kensho review <ticket>                 the full list a person approves, and the code they type to approve it
  kensho select <ticket> api|ui          the approved cases for one layer, as JSON
  kensho coverage <ticket> api|ui <test files...>
  kensho verdict <ticket> api|ui         record the test reviewer's verdicts (reviewer agent only)

Jira record
  kensho jira show <ticket>
  kensho jira linked <ticket> [KEY...]   tests Jira already links to the ticket
  kensho jira claim <ticket> <case...>   before creating their issues
  kensho jira add <ticket> <case=KEY...> after creating, or for an existing match
  kensho jira release <ticket> <case...> --token <from claim>   a claimed case that Jira does not have`;

function parse(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) rest.push(a);
    else if (a.includes('=')) flags[a.slice(2, a.indexOf('='))] = a.slice(a.indexOf('=') + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags[a.slice(2)] = argv[++i];
    else flags[a.slice(2)] = true;
  }
  return { flags, rest };
}

function root() {
  const r = P.findRoot();
  if (!r) throw new Error('this project is not set up for Kensho yet. Run /kensho:setup');
  return r;
}

function planOf(r, id) {
  const plan = P.readJson(P.ticketFile(r, id, 'cases.json'));
  if (!plan) throw new Error(`${id} has no cases.json yet. Run /kensho:cases ${id}`);
  return plan;
}

function copyMissing(from, to, made) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const dst = path.join(to, e.name);
    if (e.isDirectory()) copyMissing(src, dst, made);
    else if (!fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      made.push(dst);
    }
  }
}

function report(what, { errors, warnings }) {
  for (const w of warnings) P.print(`warning: ${w}`);
  for (const e of errors) P.print(`error: ${e}`);
  if (errors.length) throw new Error(`${what}: ${errors.length} problem(s) to fix`);
  P.print(`ok: ${what}`);
}

function checkTicketFile(t, id) {
  const errors = [];
  if (!t) return { errors: ['ticket.json is missing'], warnings: [] };
  if (t.ticket !== id) errors.push(`"ticket" is "${t.ticket}", expected "${id}"`);
  for (const k of ['summary', 'description']) if (!t[k]) errors.push(`"${k}" is missing`);
  if (!['jira', 'pasted'].includes(t.source))
    errors.push(
      '"source" must be "jira" (read with a Jira tool) or "pasted" (the user pasted it). A ticket is never written from memory',
    );
  if (!Array.isArray(t.comments)) errors.push('"comments" must be an array (use [] when there are none)');
  return { errors, warnings: [] };
}

/** The flows of the ticket's analysis, or undefined when there is no analysis to hold the cases to. */
function flowsOf(r, id) {
  const f = P.ticketFile(r, id, 'analysis.md');
  return fs.existsSync(f) ? analysis.flows(fs.readFileSync(f, 'utf8')) : undefined;
}

function runCheck(r, id, what) {
  if (what === 'ticket') return checkTicketFile(P.readJson(P.ticketFile(r, id, 'ticket.json')), id);
  if (what === 'cases')
    return cases.check(planOf(r, id), id, {
      root: r,
      config: P.loadConfig(r),
      seen: state.read(r, id).caseIds,
      flows: flowsOf(r, id),
    });
  if (what === 'analysis') {
    const f = P.ticketFile(r, id, 'analysis.md');
    return fs.existsSync(f)
      ? analysis.check(fs.readFileSync(f, 'utf8'))
      : { errors: ['analysis.md is missing'], warnings: [] };
  }
  throw new Error('check what? ticket, analysis or cases');
}

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 16);

/** Why an automation step cannot be called done, or null. The proof is the run record the pack wrote. */
function runProblem(r, id, layer) {
  const a = state.approvalOf(r, id);
  if (!a.ok) return a.why;
  const config = P.loadConfig(r);
  const run = P.readJson(P.ticketFile(r, id, `run-${layer}.json`));
  if (!run) return `there is no ${layer} test run on record`;
  if (!sign.valid(run))
    return `the ${layer} run record was not written by the stack pack's run command. Run the tests again`;
  if (run.ticket !== id || run.layer !== layer)
    return `the run on record is for ${run.ticket} ${run.layer}, not ${id} ${layer}`;
  if (!(Date.parse(run.at) >= Date.parse(a.at)))
    return `the cases were approved after the last ${layer} run. Run it again`;
  if (run.target !== P.targetOf(config, layer))
    return `the last ${layer} run was against ${run.target || 'no address'}, but the config says ${P.targetOf(config, layer)}. Run it again`;
  if (P.blockedHost(config, run.target))
    return `the last ${layer} run was against ${run.target}, which is in app.blockedHosts`;
  if (!run.ok) return `the last ${layer} run was not green (${run.failed} failed, ${run.passed} passed)`;
  for (const f of Object.keys(run.files || {})) {
    const abs = path.join(r, f);
    if (!fs.existsSync(abs) || sha(abs) !== run.files[f]) return `${f} changed after the last run. Run it again`;
  }
  const open = cases.unproven(cases.casesFor(planOf(r, id), layer), run.tests, id);
  return open.length ? open.join('; ') : reviewProblem(r, id, layer, run);
}

/** A green run shows the tests pass. The review shows they test what the cases say. */
function reviewProblem(r, id, layer, run) {
  const rev = P.readJson(P.ticketFile(r, id, `review-${layer}.json`));
  if (!rev) return `the ${layer} tests have not been reviewed against the cases. Start the kensho:test-reviewer agent`;
  if (!sign.valid(rev) || rev.ticket !== id || rev.layer !== layer)
    return `the ${layer} review record was not written by "kensho verdict". Review the tests again`;
  for (const f of Object.keys(run.files || {}))
    if (rev.files[f] !== run.files[f]) return `${f} changed after the tests were reviewed. Review them again`;
  const bad = rev.verdicts.filter((v) => v.verdict !== 'proves');
  return bad.length
    ? `the review found tests that do not prove their case: ${bad.map((v) => `TC-${v.case} ${v.verdict} (${v.why})`).join('; ')}`
    : null;
}

/** A step is done only when its output passes. */
function whyNotDone(r, id, step) {
  const fail = (c) => (c.errors.length ? c.errors.join('; ') : null);
  if (step === 'fetch') return fail(runCheck(r, id, 'ticket'));
  if (step === 'analyze') return fail(runCheck(r, id, 'analysis'));
  if (step === 'cases') return fail(runCheck(r, id, 'cases'));
  if (step === 'jira') {
    const a = state.approvalOf(r, id);
    if (!a.ok) return a.why;
    const l = ledger.read(r, id);
    if (Object.keys(l.pending).length)
      return `cases ${Object.keys(l.pending).join(', ')} were claimed but not recorded`;
    const left = planOf(r, id)
      .cases.filter((c) => !l.issues[c.id])
      .map((c) => c.id);
    return left.length ? `cases ${left.join(', ')} have no Jira issue` : null;
  }
  return runProblem(r, id, step);
}

/** Why a step may not be skipped, or null. Only work that is truly optional can be. */
function whyNotSkipped(r, id, step) {
  if (step === 'jira') return null;
  if (!['api', 'ui'].includes(step)) return `${step} cannot be skipped`;
  const n = cases.casesFor(planOf(r, id), step).length;
  return n
    ? `${n} ${step} case(s) are waiting for a test. Use "blocked" with a note when they cannot be automated now`
    : null;
}

/** Why a step that was marked done no longer is, or null. */
function lapsed(r, id, step) {
  if ((state.read(r, id).steps[step] || {}).status !== 'done' || step === 'jira') return null;
  try {
    return whyNotDone(r, id, step);
  } catch (e) {
    return e.message;
  }
}

/** Layers whose last run used a file that has changed since, as [{ layer, file }]. Writing one layer's tests can do this to the other. */
function outdatedRuns(r, id) {
  const out = [];
  for (const layer of ['api', 'ui']) {
    const run = P.readJson(P.ticketFile(r, id, `run-${layer}.json`));
    const file = Object.keys((run && run.files) || {}).find(
      (f) => !fs.existsSync(path.join(r, f)) || sha(path.join(r, f)) !== run.files[f],
    );
    if (file) out.push({ layer, file });
  }
  return out;
}

const outdatedLine = (id, o) =>
  `warning: ${o.file} changed after the last ${o.layer} run, so that run and its review no longer count. Run /kensho:automate ${id} ${o.layer} again`;

function next(r, id) {
  const done = (k) => ['done', 'skipped'].includes((state.read(r, id).steps[k] || {}).status);
  if (!done('fetch') || !done('analyze')) return `/kensho:analyze ${id}`;
  if (!done('cases')) return `/kensho:cases ${id}`;
  const plan = planOf(r, id);
  if (!state.approvalOf(r, id).ok) return `review and approve the cases: /kensho:cases ${id}`;
  for (const l of ['api', 'ui'])
    if ((!done(l) || lapsed(r, id, l)) && cases.casesFor(plan, l).length) return `/kensho:automate ${id} ${l}`;
  if (!done('jira')) return `optional: /kensho:post ${id}`;
  return 'nothing left to do';
}

function statusLine(r, id) {
  const s = state.read(r, id);
  const steps =
    state.STEPS.filter((k) => s.steps[k])
      .map((k) => `${k} ${s.steps[k].status}${lapsed(r, id, k) ? ' but no longer holds' : ''}`)
      .join(', ') || 'not started';
  const old = outdatedRuns(r, id).map((o) => o.layer);
  return `${id}: ${steps}. Next: ${next(r, id)}${old.length ? `. Out of date: the ${old.join(' and ')} run` : ''}`;
}

const cmds = {
  init({ flags }) {
    const r = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    const cfg = path.join(r, '.kensho', 'config.json');
    for (const k of ['api', 'ui'])
      if (flags[k] && !PACK_RE.test(flags[k]))
        throw new Error(`--${k} must be a stack pack name such as kensho-playwright`);
    const made = [];
    if (!fs.existsSync(cfg)) {
      if (typeof flags.name !== 'string') throw new Error('--name "<project name>" is required');
      const c = P.readJson(path.join(PLUGIN, 'templates', 'config.json'));
      c.name = flags.name;
      if (flags.api) c.stacks.api = flags.api;
      if (flags.ui) c.stacks.ui = flags.ui;
      if (flags['jira-site']) c.jira.site = flags['jira-site'];
      if (flags['jira-project']) c.jira.project = flags['jira-project'];
      P.writeJson(cfg, c);
      made.push(cfg);
    } else P.print('.kensho/config.json already exists, so it was left alone');
    copyMissing(path.join(PLUGIN, 'templates', 'knowledge'), path.join(r, '.kensho', 'knowledge'), made);
    const gi = path.join(r, '.gitignore');
    const have = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
    const add = ['.kensho/tickets/', '.kensho/config.local.json'].filter((l) => !have.split('\n').includes(l));
    if (add.length) {
      fs.appendFileSync(gi, `${have && !have.endsWith('\n') ? '\n' : ''}# Kensho\n${add.join('\n')}\n`);
      P.print(`added to .gitignore: ${add.join(', ')}`);
    }
    for (const f of made) P.print(`created ${path.relative(r, f)}`);
  },

  doctor() {
    const r = root();
    const c = P.loadConfig(r);
    let bad = 0;
    const line = (ok, text) => {
      if (!ok) bad++;
      P.print(`${ok ? 'ok     ' : 'PROBLEM'} ${text}`);
    };
    line(Number(process.versions.node.split('.')[0]) >= 18, `Node ${process.versions.node} (18 or later)`);
    line(Boolean(c.name), 'project name in .kensho/config.json');
    const roots = (c.productCode && c.productCode.paths) || [];
    if (!roots.length)
      P.print(
        'note    no product code paths: analysis will use the ticket only. Add them to .kensho/config.local.json',
      );
    for (const p of roots) line(fs.existsSync(path.resolve(r, p)), `product code: ${p}`);
    const packs = [...new Set(Object.values(c.stacks || {}).filter(Boolean))];
    if (!packs.length) P.print('note    no stack pack: you can write test cases but not automate them');
    for (const p of packs) {
      if (!PACK_RE.test(p)) {
        line(false, `"${p}" is not a valid stack pack name`);
        continue;
      }
      const run = spawnSync(p, ['doctor'], { cwd: r, encoding: 'utf8' });
      if (run.error) line(false, `${p} is not installed. Run: /plugin install ${p}@kensho`);
      else {
        P.print(`${run.stdout}${run.stderr}`.trim());
        if (run.status !== 0) bad++;
      }
    }
    if (bad) throw new Error('fix the problems above, then run this again');
    P.print('Everything is ready.');
  },

  config() {
    P.print(JSON.stringify(P.loadConfig(root()), null, 2));
  },

  guide({ rest: [name] }) {
    if (!guides().includes(name)) throw new Error(`guide must be one of: ${guides().join(', ')}`);
    P.print(fs.readFileSync(path.join(PLUGIN, 'guides', `${name}.md`), 'utf8'));
  },

  status({ rest: [id] }) {
    const r = root();
    if (!id) {
      const all = P.listTickets(r);
      P.print(
        all.length
          ? all.map((t) => statusLine(r, t)).join('\n')
          : 'No tickets yet. Start with /kensho:analyze <ticket>',
      );
      return;
    }
    P.print(statusLine(r, P.checkTicket(id)));
    if (P.readJson(P.ticketFile(r, id, 'cases.json'))) P.print(`Approval: ${state.approvalOf(r, id).why}`);
    for (const o of outdatedRuns(r, id)) P.print(outdatedLine(id, o));
    for (const [k, v] of Object.entries(state.read(r, id).steps)) {
      if (v.note) P.print(`${k}: ${v.note}`);
      const why = lapsed(r, id, k);
      if (why) P.print(`${k} no longer holds: ${why}`);
    }
  },

  step({ rest: [id, step, status], flags }) {
    const r = root();
    P.checkTicket(id);
    if (status === 'done' && state.STEPS.includes(step)) {
      const why = whyNotDone(r, id, step);
      if (why) throw new Error(`${step} is not done: ${why}`);
    }
    if (status === 'skipped' && state.STEPS.includes(step)) {
      const why = whyNotSkipped(r, id, step);
      if (why) throw new Error(`${step} cannot be skipped: ${why}`);
    }
    state.setStep(r, id, step, status, typeof flags.note === 'string' ? flags.note : undefined);
    if (step === 'cases' && status === 'done')
      state.rememberIds(
        r,
        id,
        planOf(r, id).cases.map((c) => c.id),
      );
    P.print(`${id}: ${step} ${status}`);
    // Finishing one layer is when work on it may have undone the other.
    if (['api', 'ui'].includes(step))
      for (const o of outdatedRuns(r, id)) if (o.layer !== step) P.print(outdatedLine(id, o));
  },

  redo({ rest: [id, step] }) {
    const r = root();
    const order = ['fetch', 'analyze', 'cases', 'api', 'ui'];
    const from = order.indexOf(step);
    if (from === -1) throw new Error(`redo which step? ${order.join(', ')}`);
    P.withLock(r, P.checkTicket(id), () => {
      const s = state.read(r, id);
      const cleared = step === 'api' ? ['api'] : order.slice(from);
      for (const k of cleared) delete s.steps[k];
      // Redoing the cases or anything before them means the list will be written again.
      if (from <= order.indexOf('cases')) s.approval = null;
      P.writeJson(P.ticketFile(r, id, 'state.json'), s);
      for (const k of cleared)
        if (['api', 'ui'].includes(k))
          for (const f of ['run', 'review']) fs.rmSync(P.ticketFile(r, id, `${f}-${k}.json`), { force: true });
    });
    P.print(statusLine(r, id));
  },

  check({ rest: [id, what] }) {
    report(`${id} ${what}`, runCheck(root(), P.checkTicket(id), what));
  },

  review({ rest: [id] }) {
    const r = root();
    const plan = planOf(r, P.checkTicket(id));
    const c = runCheck(r, id, 'cases');
    if (c.errors.length) return report(`${id} cases`, c);
    P.print(cases.render(plan, ledger.read(r, id).issues));
    const a = state.approvalOf(r, id);
    P.print(`\nApproval: ${a.why}`);
    if (a.ok) return;
    if (plan.questions.length)
      P.print(`This list cannot be approved yet: ${plan.questions.length} question(s) are open.`);
    else
      P.print(
        `To approve exactly this list, the user sends this as a message of their own, with nothing else in it:\n\n    approve ${id} ${state.codeOf(plan)}\n\nNo command records an approval.`,
      );
  },

  approve() {
    throw new Error(
      'no command approves test cases. Run "kensho review <ticket>", show the user the whole list, and they approve it by sending the message it ends with',
    );
  },

  select({ rest: [id, layer] }) {
    const r = root();
    if (!['api', 'ui'].includes(layer)) throw new Error('select which layer? api or ui');
    const plan = planOf(r, P.checkTicket(id));
    const a = state.approvalOf(r, id);
    if (!a.ok) throw new Error(`cannot automate ${id}: ${a.why}`);
    P.print(JSON.stringify(cases.casesFor(plan, layer), null, 2));
  },

  coverage({ rest: [id, layer, ...files] }) {
    const r = root();
    if (!['api', 'ui'].includes(layer) || !files.length)
      throw new Error('usage: kensho coverage <ticket> api|ui <test files...>');
    const list = cases.casesFor(planOf(r, P.checkTicket(id)), layer);
    const { missing, unknown } = cases.uncovered(
      list,
      files.map((f) => fs.readFileSync(path.resolve(r, f), 'utf8')),
      id,
    );
    report(`${list.length} ${layer} cases cited`, {
      errors: missing.map((n) => `TC-${n} has no test. Cite it as "${id}:TC-${n}" in the test title`),
      warnings: unknown.map((n) => `${id}:TC-${n} is cited but is not one of the ${layer} cases of ${id}`),
    });
  },

  verdict({ rest: [id, layer] }) {
    const r = root();
    if (!['api', 'ui'].includes(layer)) throw new Error('usage: kensho verdict <ticket> api|ui');
    const a = state.approvalOf(r, P.checkTicket(id));
    if (!a.ok) throw new Error(`cannot review ${id}: ${a.why}`);
    const run = P.readJson(P.ticketFile(r, id, `run-${layer}.json`));
    // A red run is reviewed too: the passing tests still need a verdict, and so does the claim that a failure is the product's fault.
    if (!run || !sign.valid(run) || !(run.tests || []).length)
      throw new Error(`there is no ${layer} run to review. The tests are run first`);
    for (const f of Object.keys(run.files))
      if (!fs.existsSync(path.join(r, f)) || sha(path.join(r, f)) !== run.files[f])
        throw new Error(`${f} changed after the last run. It must be run again before it is reviewed`);
    const draft = P.readJson(P.ticketFile(r, id, `verdicts-${layer}.json`));
    if (!draft)
      throw new Error(
        `write the verdicts to .kensho/tickets/${id}/verdicts-${layer}.json first (see: kensho guide test-review)`,
      );
    const list = cases.casesFor(planOf(r, id), layer);
    const errors = cases.verdictProblems(list, run.tests, draft.verdicts, id);
    if (errors.length) return report(`${id} ${layer} verdicts`, { errors, warnings: [] });
    const rec = {
      ticket: id,
      layer,
      at: new Date().toISOString(),
      files: run.files,
      verdicts: draft.verdicts.map(({ case: n, test, verdict, why }) => ({ case: n, test, verdict, why })),
    };
    P.writeJson(P.ticketFile(r, id, `review-${layer}.json`), { ...rec, sig: sign.sigOf(rec) });
    const bad = rec.verdicts.filter((v) => v.verdict !== 'proves');
    for (const v of bad) P.print(`TC-${v.case} ${v.verdict}: ${v.why}`);
    P.print(`${id} ${layer}: ${rec.verdicts.length - bad.length} of ${rec.verdicts.length} tests prove their case`);
    if (bad.length) process.exitCode = 1;
  },

  jira({ rest: [sub, id, ...args], flags }) {
    const r = root();
    P.checkTicket(id);
    if (sub === 'show') return P.print(JSON.stringify(ledger.read(r, id), null, 2));
    if (sub === 'linked') {
      const loose = ledger.linked(r, id, args);
      return P.print(
        loose.length
          ? `not matched to a case yet: ${loose.join(', ')}`
          : 'recorded, every linked test is matched to a case',
      );
    }
    const known = planOf(r, id).cases.map((c) => c.id);
    if (!args.length) throw new Error(`usage: kensho jira ${sub} <ticket> <case...>`);
    if (sub === 'claim' || sub === 'add') {
      const a = state.approvalOf(r, id);
      if (!a.ok) throw new Error(`cannot post ${id}: ${a.why}`);
      const token = ledger[sub](r, id, args, known);
      if (sub === 'claim')
        return P.print(
          `claim: ${args.join(', ')}\nThese cases are yours until you record or release them. To release one that Jira does not have: kensho jira release ${id} <case...> --token ${token}`,
        );
    } else if (sub === 'release') ledger.release(r, id, args, typeof flags.token === 'string' ? flags.token : '');
    else throw new Error('jira what? show, linked, claim, add or release');
    P.print(`${sub}: ${args.join(', ')}`);
  },
};

function main(argv) {
  const [cmd, ...more] = argv;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') return P.print(help());
  if (!Object.prototype.hasOwnProperty.call(cmds, cmd)) throw new Error(`unknown command "${cmd}". Run: kensho help`);
  return cmds[cmd](parse(more));
}

try {
  main(process.argv.slice(2));
} catch (e) {
  P.print(`kensho: ${e.message}`, 2);
  process.exit(1);
}
