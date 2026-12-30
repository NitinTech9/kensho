'use strict';
// jira.json: which test case became which Jira issue. It is what stops a re-run creating duplicates.
// A case is claimed before its issue is created, so a create whose reply was lost is looked up, not repeated.
const { readJson, writeJson, ticketFile, withLock } = require('./project.js');

const file = (root, id) => ticketFile(root, id, 'jira.json');
const read = (root, id) =>
  readJson(file(root, id)) || { ticket: id, checkedAt: null, existing: [], issues: {}, pending: {} };
const CHECK_HOURS = 24;

function update(root, id, fn) {
  return withLock(root, id, () => {
    const l = read(root, id);
    const out = fn(l);
    writeJson(file(root, id), l);
    return out;
  });
}

const KEY = /^[A-Z][A-Z0-9]+-\d+$/;
const RELEASE_MINUTES = 15;
const crypto = require('crypto');
const claimedAt = (p) => Date.parse(typeof p === 'string' ? p : (p || {}).at || 0);

/** "01" and "1" are the same case. */
function caseId(text) {
  if (!/^\d+$/.test(String(text))) throw new Error(`"${text}" is not a case number`);
  return String(Number(text));
}

function pairs(args) {
  return args.map((a) => {
    const m = /^(\d+)=(.+)$/.exec(a);
    if (!m || !KEY.test(m[2])) throw new Error(`"${a}" should look like 3=ABC-456`);
    return [caseId(m[1]), m[2]];
  });
}

/** Record every test issue Jira already links to the ticket (keys may be empty). */
const linked = (root, id, keys) =>
  update(root, id, (l) => {
    for (const k of keys) if (!KEY.test(k)) throw new Error(`"${k}" is not a Jira key`);
    l.existing = keys;
    l.checkedAt = new Date().toISOString();
    return keys.filter((k) => !Object.values(l.issues).includes(k));
  });

const claim = (root, id, args, known) =>
  update(root, id, (l) => {
    if (!l.checkedAt || Date.now() - Date.parse(l.checkedAt) > CHECK_HOURS * 36e5)
      throw new Error('first look up the tests Jira already links to this ticket, then run: kensho jira linked');
    const stuck = Object.keys(l.pending);
    if (stuck.length)
      throw new Error(
        `cases ${stuck.join(', ')} were claimed but never recorded. Search Jira for them, then run "kensho jira add" or "kensho jira release"`,
      );
    const ids = args.map(caseId);
    for (const n of ids) {
      if (!known.includes(Number(n))) throw new Error(`there is no case ${n}`);
      if (l.issues[n]) throw new Error(`case ${n} is already ${l.issues[n]}`);
    }
    const token = crypto.randomBytes(4).toString('hex');
    for (const n of ids) l.pending[n] = { at: new Date().toISOString(), token };
    return token;
  });

/** An issue is recorded for a case that was claimed, or when Jira already linked that issue to the ticket. */
const add = (root, id, args, known) =>
  update(root, id, (l) => {
    for (const [n, key] of pairs(args)) {
      if (!known.includes(Number(n))) throw new Error(`there is no case ${n}`);
      if (l.issues[n] === key) continue;
      if (l.issues[n]) throw new Error(`case ${n} is already ${l.issues[n]}`);
      const other = Object.keys(l.issues).find((o) => l.issues[o] === key);
      if (other) throw new Error(`${key} is already used by case ${other}`);
      if (!l.pending[n] && !l.existing.includes(key))
        throw new Error(
          `case ${n} was not claimed, and ${key} is not one of the tests Jira links to ${id}. Claim before creating ("kensho jira claim"), or record the linked tests first ("kensho jira linked")`,
        );
      l.issues[n] = key;
      delete l.pending[n];
    }
  });

/** Give up a claim. Whoever made it holds its token. Anyone else must wait until the create it stands for can no longer be on its way. */
const release = (root, id, args, token) =>
  update(root, id, (l) => {
    const ids = args.map(caseId);
    for (const n of ids) {
      const p = l.pending[n];
      const age = Date.now() - claimedAt(p);
      if (p && !(token && p.token === token) && age < RELEASE_MINUTES * 6e4)
        throw new Error(
          `case ${n} was claimed ${Math.round(age / 6e4)} minute(s) ago, maybe by another session that is still creating its issue. Release it with the token its claim printed, or once it is ${RELEASE_MINUTES} minutes old`,
        );
    }
    ids.forEach((n) => delete l.pending[n]);
  });

module.exports = { read, linked, claim, add, release };
