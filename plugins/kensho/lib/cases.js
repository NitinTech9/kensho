'use strict';
// cases.json: the checks a list must pass, the list a person reviews, and what proves a case.
const fs = require('fs');
const path = require('path');
const LAYERS = ['ui', 'api', 'manual'];
const EVIDENCE = ['ticket', 'comment', 'pr', 'source', 'probe', 'existing-test', 'user-decision'];
const ENDPOINT = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;

/** Why a `source` reference is not usable, or null. Only a ref with a folder in it can be looked up. */
function sourceProblem(ref, roots) {
  const m = /^([^\s:]+):(\d+)/.exec(String(ref));
  if (!m) return `"${ref}" should be file:line, such as src/orders.js:57`;
  const dirs = roots.filter((d) => fs.existsSync(d));
  if (!m[1].includes('/') || !dirs.length) return null;
  const file = dirs.map((d) => path.resolve(d, m[1])).find((f) => fs.existsSync(f));
  if (!file) return `${m[1]} is not a file in the product code`;
  return fs.readFileSync(file, 'utf8').split('\n').length < Number(m[2]) ? `${m[1]} has no line ${m[2]}` : null;
}

/** Problems with the number of one case, given every number used so far. */
function idProblems(c, used, seen) {
  const at = `TC-${c.id}`;
  const highest = Math.max(0, ...seen);
  const errors = [];
  if (used.has(c.id)) errors.push(`${at} is used twice`);
  if (!seen.includes(c.id) && c.id < highest)
    errors.push(
      `${at}: numbers are never reused, and ${highest} has been used. A new case gets the next unused number`,
    );
  return errors;
}

/** Problems with the sentence of one case. `texts` maps each sentence seen so far to its case. */
function textProblems(c, texts) {
  const at = `TC-${c.id}`;
  const errors = [];
  const warnings = [];
  const words = String(c.text || '').split(/\s+/).length;
  if (!/^Verify that /.test(c.text || '')) errors.push(`${at}: text must start with "Verify that "`);
  else if (words > 35) warnings.push(`${at}: ${words} words, aim for 35 or fewer`);
  const key = String(c.text).toLowerCase().replace(/\s+/g, ' ').trim();
  if (texts.has(key)) errors.push(`${at} repeats TC-${texts.get(key)}`);
  else texts.set(key, c.id);
  return { errors, warnings };
}

/** Problems with what the expected result of one case rests on. */
function evidenceProblems(c, products) {
  const at = `TC-${c.id}`;
  const errors = [];
  const ev = Array.isArray(c.evidence) ? c.evidence : [];
  if (!ev.length) errors.push(`${at}: no evidence. Say what the expected result rests on, or move it to "questions"`);
  for (const e of ev) {
    if (!e || !EVIDENCE.includes(e.kind) || !e.ref)
      errors.push(`${at}: each evidence needs a kind (${EVIDENCE.join(', ')}) and a ref`);
    else if (e.kind === 'source' && sourceProblem(e.ref, products))
      errors.push(`${at}: evidence ${sourceProblem(e.ref, products)}`);
  }
  if (c.knownBug !== undefined && (typeof c.knownBug !== 'string' || !c.knownBug.trim()))
    errors.push(`${at}: knownBug must be the reason, in one line`);
  // A known bug turns a red test green, so a person must have confirmed it first.
  else if (c.knownBug && !ev.some((e) => e && e.kind === 'user-decision'))
    errors.push(
      `${at}: knownBug needs evidence of kind "user-decision": the user confirmed the bug and chose to keep the test as an expected failure. Until then leave knownBug out, report the bug as a finding, and let the test fail`,
    );
  return errors;
}

/** Problems with where one case is tested and what it starts from. */
function layerProblems(c) {
  const at = `TC-${c.id}`;
  const errors = [];
  if (!c.section) errors.push(`${at}: section is missing`);
  if (!LAYERS.includes(c.layer)) errors.push(`${at}: layer must be ${LAYERS.join(', ')}`);
  if (c.layer !== 'manual' && !c.given)
    errors.push(`${at}: "given" is missing (the data or state the test starts from)`);
  if (c.layer !== 'api') return errors;
  if (!ENDPOINT.test(c.endpoint || '')) errors.push(`${at}: endpoint must look like "POST /orders/{id}"`);
  const st = c.expected && c.expected.status;
  if (!Number.isInteger(st)) errors.push(`${at}: expected.status must be one exact status code`);
  else if (st >= 500)
    errors.push(`${at}: a ${st} is a bug, not an expected result. Assert the correct status and set knownBug`);
  return errors;
}

/** Every flow the analysis found is tested, or a finding says why it is not. */
function flowProblems(plan, flows) {
  const errors = [];
  const ids = flows.map((f) => f.id);
  const covered = new Set();
  for (const x of [...plan.cases, ...plan.findings]) {
    for (const f of Array.isArray(x.flows) ? x.flows : []) {
      if (!ids.includes(f))
        errors.push(`${x.id ? `TC-${x.id}` : `finding "${x.title}"`}: there is no flow ${f} in the analysis`);
      covered.add(f);
    }
  }
  for (const f of flows)
    if (!covered.has(f.id))
      errors.push(
        `flow ${f.id} (${f.text}) has no case. Add "flows": ["${f.id}"] to the case that covers it, or to a finding that says why it is not tested`,
      );
  return errors;
}

/** Per endpoint: the cases a reviewer nearly always asks for. */
function endpointProblems(plan) {
  const errors = [];
  if (
    plan.publicEndpoints !== undefined &&
    (!Array.isArray(plan.publicEndpoints) || plan.publicEndpoints.some((e) => !ENDPOINT.test(e)))
  )
    errors.push('"publicEndpoints" must be a list such as ["GET /health"]');
  const byEndpoint = new Map();
  for (const c of plan.cases)
    if (c.layer === 'api' && c.endpoint) byEndpoint.set(c.endpoint, [...(byEndpoint.get(c.endpoint) || []), c]);
  const open = new Set(plan.publicEndpoints || []);
  for (const [ep, list] of byEndpoint) {
    const status = list.map((c) => c.expected && c.expected.status);
    if (!open.has(ep) && !status.some((s) => s === 401 || s === 403))
      errors.push(
        `${ep}: no case for a request that is not signed in (401 or 403). If it is public, list it in "publicEndpoints"`,
      );
    if (!/^GET /.test(ep) && !list.some((c) => c.expected && c.expected.persisted))
      errors.push(
        `${ep} changes data: one case needs expected.persisted (what must be saved, and how the test reads it back)`,
      );
  }
  return errors;
}

/** Findings and questions that are missing what the reader needs. */
function noteProblems(plan) {
  const errors = [];
  for (const [i, f] of plan.findings.entries())
    if (!f.title || !f.needs) errors.push(`finding ${i + 1}: title and needs are required`);
  for (const [i, q] of plan.questions.entries()) if (!q.question) errors.push(`question ${i + 1}: question is missing`);
  return errors;
}

/** Problems with the shape of the file. With any of these, nothing else is checked. */
function shapeProblems(plan, id) {
  const errors = [];
  if (plan.ticket !== id) errors.push(`"ticket" is "${plan.ticket}", expected "${id}"`);
  for (const k of ['cases', 'findings', 'questions'])
    if (!Array.isArray(plan[k])) errors.push(`"${k}" must be an array (use [] when there are none)`);
  return errors;
}

/** { errors, warnings } for a parsed cases.json. `seen` is every case number used so far. */
function check(plan, id, { root, config = {}, seen = [], flows } = {}) {
  const warnings = [];
  if (!plan || typeof plan !== 'object') return { errors: ['cases.json is empty'], warnings };
  const errors = shapeProblems(plan, id);
  if (errors.length) return { errors, warnings };
  if (!plan.cases.length) errors.push('there are no cases');
  const products = root ? ((config.productCode || {}).paths || []).map((p) => path.resolve(root, p)) : [];

  const used = new Set();
  const texts = new Map();
  for (const c of plan.cases) {
    if (!Number.isInteger(c.id) || c.id < 1) {
      errors.push(`a case has id "${c.id}": ids are whole numbers from 1`);
      continue;
    }
    const text = textProblems(c, texts);
    errors.push(...idProblems(c, used, seen), ...text.errors, ...evidenceProblems(c, products), ...layerProblems(c));
    warnings.push(...text.warnings);
    used.add(c.id);
  }
  errors.push(...noteProblems(plan));
  if (flows) errors.push(...flowProblems(plan, flows));
  errors.push(...endpointProblems(plan));
  if (plan.cases.length > 40)
    warnings.push(`${plan.cases.length} cases is a lot to review. Merge cases that share the same steps and result`);
  return { errors, warnings };
}

const cell = (s) =>
  String(s === undefined || s === null || s === '' ? '-' : s)
    .replace(/\|/g, '\\|')
    .replace(/\s*\n\s*/g, ' ');
const flat = (v) => (typeof v === 'string' ? v : JSON.stringify(v)).replace(/\s*\n\s*/g, ' ');

/** Everything a person approves, as Markdown: every field of every case, because all of it is in the approval. `keys` maps case id to an existing Jira key. */
function render(plan, keys = {}) {
  const out = [`# Test cases for ${plan.ticket}: ${plan.summary || ''}`.trim(), ''];
  if (plan.questions.length) {
    out.push('## Questions to answer first', '');
    plan.questions.forEach((q, i) => {
      out.push(
        `${i + 1}. ${q.question}${q.cases && q.cases.length ? ` (affects ${q.cases.map((n) => `TC-${n}`).join(', ')})` : ''}`,
      );
      for (const o of q.options || []) out.push(`   - ${o}`);
    });
    out.push('');
  }
  out.push('## Findings and risks', '');
  if (!plan.findings.length) out.push('None.');
  plan.findings.forEach((f, i) => out.push(`${i + 1}. **${f.title}** ${f.detail || ''} **Needs:** ${f.needs}`));
  out.push('', '## Test cases', '', '| # | Test case | Section | Type | In Jira |', '|---|---|---|---|---|');
  for (const c of plan.cases)
    out.push(
      `| ${c.id} | ${cell(c.text)}${c.knownBug ? ' **(known bug)**' : ''} | ${cell(c.section)} | ${c.layer} | ${keys[c.id] || '-'} |`,
    );
  const n = (l) => plan.cases.filter((c) => c.layer === l).length;
  out.push('', `**Total: ${plan.cases.length}** (UI ${n('ui')}, API ${n('api')}, manual ${n('manual')})`);

  out.push('', '## What each case starts from and expects', '');
  for (const c of plan.cases) {
    out.push(`**TC-${c.id}**${c.endpoint ? ` \`${c.endpoint}\`` : ''}`);
    if (c.knownBug) out.push(`- Known bug, so its test is expected to fail: ${flat(c.knownBug)}`);
    if (c.given) out.push(`- Given: ${flat(c.given)}`);
    for (const [k, v] of Object.entries(c.expected || {})) out.push(`- Expected ${k}: ${flat(v)}`);
    for (const e of c.evidence || []) out.push(`- Evidence (${e.kind}): ${flat(e.ref)}`);
    for (const [k, v] of Object.entries(c))
      if (!['id', 'text', 'section', 'layer', 'endpoint', 'knownBug', 'given', 'expected', 'evidence'].includes(k))
        out.push(`- ${k}: ${flat(v)}`);
    out.push('');
  }
  const open = plan.publicEndpoints || [];
  out.push(
    `**Endpoints with no sign-in case, because they are public:** ${open.length ? open.map((e) => `\`${e}\``).join(', ') : 'none'}`,
  );
  return out.join('\n');
}

const casesFor = (plan, layer) => plan.cases.filter((c) => c.layer === layer);

/** A test cites a case as "<ticket>:TC-<id>" in its title. The ticket is there because numbers start at 1 for every ticket. */
const cited = (text, ticket) =>
  [...String(text).matchAll(new RegExp(`\\b${ticket}:TC-(\\d+)\\b`, 'g'))].map((m) => Number(m[1]));

/** Before a run: which of these case ids no file cites, and which cited ids are not cases. */
function uncovered(list, sources, ticket) {
  const all = new Set(sources.flatMap((src) => cited(src, ticket)));
  return {
    missing: list.filter((c) => !all.has(c.id)).map((c) => c.id),
    unknown: [...all].filter((n) => !list.some((c) => c.id === n)).sort((a, b) => a - b),
  };
}

/** After a run: why each case is not proven by the tests that ran. `tests` is [{ title, status }] from the run record. */
function unproven(list, tests, ticket) {
  const by = new Map();
  for (const t of tests || []) for (const n of cited(t.title, ticket)) by.set(n, [...(by.get(n) || []), t]);
  const out = [];
  for (const c of list) {
    const mine = by.get(c.id) || [];
    const want = c.knownBug ? 'expected-failure' : 'passed';
    const bad = mine.find((t) => t.status !== want);
    if (!mine.length)
      out.push(`TC-${c.id} has no test in the last run (cite it as "${ticket}:TC-${c.id}" in the test title)`);
    else if (bad && c.knownBug)
      out.push(
        `TC-${c.id} is an approved known bug, so its test must be marked as an expected failure and fail, but "${bad.title}" ${bad.status}`,
      );
    else if (bad)
      out.push(
        `TC-${c.id}: "${bad.title}" was ${bad.status}. Only a pass proves a case${bad.status === 'expected-failure' ? ', and an expected failure needs knownBug on the approved case' : ''}`,
      );
  }
  return out;
}

const VERDICTS = ['proves', 'weak', 'wrong'];

/** Problems in a reviewer's verdicts: one for every test that cites a case, each with a reason. `tests` is from the run record. */
function verdictProblems(list, tests, verdicts, ticket) {
  const out = [];
  if (!Array.isArray(verdicts)) return ['"verdicts" must be a list'];
  for (const [i, v] of verdicts.entries()) {
    const at = `verdict ${i + 1}`;
    if (!v || !list.some((c) => c.id === v.case)) out.push(`${at}: "case" must be the number of one of these cases`);
    else if (!(tests || []).some((t) => t.title === v.test && cited(t.title, ticket).includes(v.case)))
      out.push(`${at}: "test" must be the full title of a test in the last run that cites TC-${v.case}`);
    if (!v || !VERDICTS.includes(v.verdict)) out.push(`${at}: "verdict" must be ${VERDICTS.join(', ')}`);
    if (!v || typeof v.why !== 'string' || v.why.trim().split(/\s+/).length < 5)
      out.push(`${at}: "why" must say what the test checks and how that matches the case, or what is missing`);
  }
  for (const c of list) {
    for (const t of (tests || []).filter((x) => cited(x.title, ticket).includes(c.id))) {
      if (!verdicts.some((v) => v && v.case === c.id && v.test === t.title))
        out.push(`TC-${c.id}: no verdict for "${t.title}"`);
    }
  }
  return out;
}

module.exports = { LAYERS, EVIDENCE, VERDICTS, check, render, casesFor, uncovered, unproven, verdictProblems };
