'use strict';
// One ticket's progress and the human approval of its test cases.
const crypto = require('crypto');
const { readJson, writeJson, ticketFile, withLock } = require('./project.js');
const sign = require('./sign.js');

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

/** What a person approves: the findings, the questions, every case and the endpoints excused from a sign-in case. Formatting does not count. */
function hashCases(plan) {
  const { cases = [], findings = [], questions = [], publicEndpoints = [] } = plan;
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ cases, findings, questions, publicEndpoints }))
    .digest('hex')
    .slice(0, 16);
}

/** What the person types back to approve the list that `kensho review` showed. */
const codeOf = (plan) => hashCases(plan).slice(0, 8);

const approvalText = (id, a) => [id, a.hash, a.by, a.at, a.cases].join('\n');

/** Called only by the hook that reads the person's own message (approve.js). */
function approve(root, id, plan, by) {
  return withLock(root, id, () => {
    const s = read(root, id);
    const a = { hash: hashCases(plan), by, at: new Date().toISOString(), cases: plan.cases.length };
    s.approval = { ...a, sig: sign.hmac(approvalText(id, a)) };
    writeJson(file(root, id), s);
    return s.approval;
  });
}

function clearApproval(root, id) {
  return withLock(root, id, () => {
    const s = read(root, id);
    s.approval = null;
    writeJson(file(root, id), s);
  });
}

/** { ok, why, at }: an approval counts only for the exact list the person saw, and only when the approval hook recorded it. */
function approvalOf(root, id) {
  const plan = readJson(ticketFile(root, id, 'cases.json'));
  if (!plan) return { ok: false, why: 'there are no test cases yet' };
  const a = read(root, id).approval;
  if (!a) return { ok: false, why: 'nobody has approved the test cases' };
  if (!a.sig || !sign.same(a.sig, sign.hmac(approvalText(id, a))))
    return {
      ok: false,
      why: 'the approval on record was not given by a person on this computer. Show the list again and ask them to approve it',
    };
  if (a.hash !== hashCases(plan)) return { ok: false, why: `the test cases changed after ${a.by} approved them` };
  return { ok: true, why: `approved by ${a.by} on ${a.at.slice(0, 10)}`, at: a.at };
}

/** Case numbers are permanent, so remember every one that has been used. */
function rememberIds(root, id, ids) {
  return withLock(root, id, () => {
    const s = read(root, id);
    s.caseIds = [...new Set([...(s.caseIds || []), ...ids])].sort((a, b) => a - b);
    writeJson(file(root, id), s);
  });
}

module.exports = { STEPS, STATUSES, read, setStep, approve, clearApproval, approvalOf, hashCases, codeOf, rememberIds };
