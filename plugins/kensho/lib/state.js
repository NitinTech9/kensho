'use strict';
// One ticket's progress and the human approval of its test cases.
const crypto = require('crypto');
const { readJson, writeJson, ticketFile, withLock } = require('./project.js');

const STEPS = ['fetch', 'analyze', 'cases', 'jira', 'api', 'ui'];
const STATUSES = ['running', 'done', 'failed', 'blocked', 'skipped'];

const file = (root, id) => ticketFile(root, id, 'state.json');
const read = (root, id) => readJson(file(root, id)) || { ticket: id, steps: {}, approval: null };

function setStep(root, id, step, status, note) {
  if (!STEPS.includes(step)) throw new Error(`unknown step "${step}" (one of ${STEPS.join(', ')})`);
  if (!STATUSES.includes(status)) throw new Error(`unknown status "${status}" (one of ${STATUSES.join(', ')})`);
  return withLock(root, id, () => {
    const s = read(root, id);
    s.steps[step] = { status, at: new Date().toISOString(), ...(note ? { note } : {}) };
    writeJson(file(root, id), s);
    return s;
  });
}

/** What a person approves: the findings, the questions and every case. Formatting does not count. */
function hashCases(plan) {
  const { cases = [], findings = [], questions = [] } = plan;
  return crypto.createHash('sha256').update(JSON.stringify({ cases, findings, questions })).digest('hex').slice(0, 16);
}

function approve(root, id, plan, by, note) {
  if (!by) throw new Error('--by "<name of the person who approved>" is required');
  return withLock(root, id, () => {
    const s = read(root, id);
    s.approval = { hash: hashCases(plan), by, at: new Date().toISOString(), cases: plan.cases.length, ...(note ? { note } : {}) };
    writeJson(file(root, id), s);
    return s.approval;
  });
}

/** { ok, why }: an approval counts only for the exact list the person saw. */
function approvalOf(root, id) {
  const plan = readJson(ticketFile(root, id, 'cases.json'));
  if (!plan) return { ok: false, why: 'there are no test cases yet' };
  const a = read(root, id).approval;
  if (!a) return { ok: false, why: 'nobody has approved the test cases' };
  if (a.hash !== hashCases(plan)) return { ok: false, why: `the test cases changed after ${a.by} approved them` };
  return { ok: true, why: `approved by ${a.by} on ${a.at.slice(0, 10)}` };
}

module.exports = { STEPS, STATUSES, read, setStep, approve, approvalOf, hashCases };
