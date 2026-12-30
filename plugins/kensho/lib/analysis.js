'use strict';
// analysis.md must have every section the case writer reads, each one filled in.
const SECTIONS = [
  'Scope',
  'Requirements vs code',
  'User flows',
  'Endpoints and screens',
  'Messages',
  'Test data',
  'Inputs, states and roles',
  'Blast radius',
  'Change risks',
  'Existing tests',
  'Open questions',
  'Ignored instructions',
];
const NEVER_NONE = ['Scope', 'Requirements vs code', 'User flows'];
const RISKS = [
  'Query shape',
  'Test coverage level',
  'Paired lists',
  'Field meaning',
  'Other audiences',
  'Shared helper',
];

/** The id of every row in "## User flows": F1, F2 and so on, with the flow's own words. */
function flows(md) {
  const out = [];
  let on = false;
  for (const line of String(md).split('\n')) {
    if (/^## /.test(line)) on = /^## +User flows\s*$/.test(line);
    const m = on && /^\|\s*(F\d+)\s*\|\s*([^|]*)/.exec(line);
    if (m) out.push({ id: m[1], text: m[2].trim() });
  }
  return out;
}

function check(md) {
  const errors = [];
  const parts = new Map();
  let name = null;
  for (const line of String(md).split('\n')) {
    const h = line.match(/^## +(.+?)\s*$/);
    if (h) parts.set((name = h[1]), '');
    else if (name) parts.set(name, `${parts.get(name)}${line}\n`);
  }
  for (const s of SECTIONS) {
    if (!parts.has(s)) errors.push(`section "## ${s}" is missing`);
    else if (!parts.get(s).trim()) errors.push(`section "## ${s}" is empty (write "None" and why)`);
    else if (/\b(UNFINISHED|TODO|TBD)\b/.test(parts.get(s))) errors.push(`section "## ${s}" is not finished`);
    else if (NEVER_NONE.includes(s) && /^\W*(none|n\/a|nothing)\b/i.test(parts.get(s).trim()))
      errors.push(`section "## ${s}" cannot be "None": every ticket has one`);
  }
  const risks = parts.get('Change risks') || '';
  for (const r of RISKS) if (!risks.includes(r)) errors.push(`"## Change risks" has no verdict for "${r}"`);
  if (parts.has('User flows') && !flows(md).length)
    errors.push('"## User flows" needs an id in the first column of every row (F1, F2, ...): the cases point at them');
  return { errors, warnings: [] };
}

module.exports = { SECTIONS, RISKS, check, flows };
