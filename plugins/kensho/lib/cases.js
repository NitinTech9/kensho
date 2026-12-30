'use strict';
// cases.json: the checks a list must pass, the table a person reviews, and which stage owns a case.
const LAYERS = ['ui', 'api', 'manual'];
const EVIDENCE = ['ticket', 'comment', 'pr', 'source', 'probe', 'existing-test', 'user-decision'];
const ENDPOINT = /^(GET|POST|PUT|PATCH|DELETE) \/\S*$/;

/** { errors, warnings } for a parsed cases.json. */
function check(plan, id) {
  const errors = [];
  const warnings = [];
  if (!plan || typeof plan !== 'object') return { errors: ['cases.json is empty'], warnings };
  if (plan.ticket !== id) errors.push(`"ticket" is "${plan.ticket}", expected "${id}"`);
  for (const k of ['cases', 'findings', 'questions']) if (!Array.isArray(plan[k])) errors.push(`"${k}" must be an array (use [] when there are none)`);
  if (errors.length) return { errors, warnings };
  if (!plan.cases.length) errors.push('there are no cases');

  const seen = new Set();
  const texts = new Map();
  for (const c of plan.cases) {
    const at = `TC-${c.id}`;
    if (!Number.isInteger(c.id) || c.id < 1) {
      errors.push(`a case has id "${c.id}": ids are whole numbers from 1`);
      continue;
    }
    if (seen.has(c.id)) errors.push(`${at} is used twice`);
    seen.add(c.id);
    if (!/^Verify that /.test(c.text || '')) errors.push(`${at}: text must start with "Verify that "`);
    else if (c.text.split(/\s+/).length > 45) warnings.push(`${at}: ${c.text.split(/\s+/).length} words, aim for 35 or fewer`);
    const key = String(c.text).toLowerCase().replace(/\s+/g, ' ').trim();
    if (texts.has(key)) errors.push(`${at} repeats TC-${texts.get(key)}`);
    else texts.set(key, c.id);
    if (!c.section) errors.push(`${at}: section is missing`);
    if (!LAYERS.includes(c.layer)) errors.push(`${at}: layer must be ${LAYERS.join(', ')}`);
    const ev = Array.isArray(c.evidence) ? c.evidence : [];
    if (!ev.length) errors.push(`${at}: no evidence. Say what the expected result rests on, or move it to "questions"`);
    for (const e of ev) if (!e || !EVIDENCE.includes(e.kind) || !e.ref) errors.push(`${at}: each evidence needs a kind (${EVIDENCE.join(', ')}) and a ref`);
    if (c.layer !== 'manual' && !c.given) errors.push(`${at}: "given" is missing (the data or state the test starts from)`);
    if (c.layer === 'api') {
      if (!ENDPOINT.test(c.endpoint || '')) errors.push(`${at}: endpoint must look like "POST /orders/{id}"`);
      const st = c.expected && c.expected.status;
      if (!Number.isInteger(st)) errors.push(`${at}: expected.status must be one exact status code`);
      else if (st >= 500) errors.push(`${at}: a ${st} is a bug, not an expected result. Assert the correct status and set knownBug`);
    }
  }
  for (const [i, f] of plan.findings.entries()) if (!f.title || !f.needs) errors.push(`finding ${i + 1}: title and needs are required`);
  for (const [i, q] of plan.questions.entries()) if (!q.question) errors.push(`question ${i + 1}: question is missing`);

  // Per endpoint: the cases a reviewer nearly always asks for.
  const byEndpoint = new Map();
  for (const c of plan.cases) if (c.layer === 'api' && c.endpoint) byEndpoint.set(c.endpoint, [...(byEndpoint.get(c.endpoint) || []), c]);
  const open = new Set(plan.publicEndpoints || []);
  for (const [ep, list] of byEndpoint) {
    const status = list.map((c) => c.expected && c.expected.status);
    if (!open.has(ep) && !status.some((s) => s === 401 || s === 403)) errors.push(`${ep}: no case for a request that is not signed in (401 or 403). If it is public, list it in "publicEndpoints"`);
    if (!/^GET /.test(ep) && !list.some((c) => c.expected && c.expected.persisted)) errors.push(`${ep} changes data: one case needs expected.persisted (what must be saved, and how the test reads it back)`);
  }
  if (plan.cases.length > 40) warnings.push(`${plan.cases.length} cases is a lot to review. Merge cases that share the same steps and result`);
  return { errors, warnings };
}

const cell = (s) => String(s === undefined || s === null || s === '' ? '-' : s).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/** The full list a person reviews, as Markdown. `keys` maps case id to an existing Jira key. */
function render(plan, keys = {}) {
  const out = [`# Test cases for ${plan.ticket}: ${plan.summary || ''}`.trim(), ''];
  if (plan.questions.length) {
    out.push('## Questions to answer first', '');
    plan.questions.forEach((q, i) => {
      out.push(`${i + 1}. ${q.question}${q.cases && q.cases.length ? ` (affects ${q.cases.map((n) => `TC-${n}`).join(', ')})` : ''}`);
      for (const o of q.options || []) out.push(`   - ${o}`);
    });
    out.push('');
  }
  out.push('## Findings and risks', '');
  if (!plan.findings.length) out.push('None.');
  plan.findings.forEach((f, i) => out.push(`${i + 1}. **${f.title}** ${f.detail || ''} **Needs:** ${f.needs}`));
  out.push('', '## Test cases', '', '| # | Test case | Section | Type | In Jira |', '|---|---|---|---|---|');
  for (const c of plan.cases) out.push(`| ${c.id} | ${cell(c.text)}${c.knownBug ? ' **(known bug)**' : ''} | ${cell(c.section)} | ${c.layer} | ${keys[c.id] || '-'} |`);
  const n = (l) => plan.cases.filter((c) => c.layer === l).length;
  out.push('', `**Total: ${plan.cases.length}** (UI ${n('ui')}, API ${n('api')}, manual ${n('manual')})`);
  return out.join('\n');
}

const casesFor = (plan, layer) => plan.cases.filter((c) => c.layer === layer);

/** Which of these case ids no file cites. A test cites a case with "TC-<id>" in its title or a comment. */
function uncovered(list, sources) {
  const cited = new Set();
  for (const src of sources) for (const m of src.matchAll(/\bTC-(\d+)\b/g)) cited.add(Number(m[1]));
  return { missing: list.filter((c) => !cited.has(c.id)).map((c) => c.id), unknown: [...cited].filter((n) => !list.some((c) => c.id === n)).sort((a, b) => a - b) };
}

module.exports = { LAYERS, EVIDENCE, check, render, casesFor, uncovered };
