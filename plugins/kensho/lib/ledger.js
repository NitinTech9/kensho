'use strict';
// jira.json: which test case became which Jira issue. It is what stops a re-run creating duplicates.
// A case is claimed before its issue is created, so a create whose reply was lost is looked up, not repeated.
const { readJson, writeJson, ticketFile, withLock } = require('./project.js');

const file = (root, id) => ticketFile(root, id, 'jira.json');
const read = (root, id) => readJson(file(root, id)) || { ticket: id, checkedAt: null, existing: [], issues: {}, pending: {} };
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
function pairs(args) {
  return args.map((a) => {
    const m = /^(\d+)=(.+)$/.exec(a);
    if (!m || !KEY.test(m[2])) throw new Error(`"${a}" should look like 3=ABC-456`);
    return [m[1], m[2]];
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

const claim = (root, id, ids, known) =>
  update(root, id, (l) => {
    if (!l.checkedAt || Date.now() - Date.parse(l.checkedAt) > CHECK_HOURS * 36e5) throw new Error('first look up the tests Jira already links to this ticket, then run: kensho jira linked');
    const stuck = Object.keys(l.pending);
    if (stuck.length) throw new Error(`cases ${stuck.join(', ')} were claimed but never recorded. Search Jira for them, then run "kensho jira add" or "kensho jira release"`);
    for (const n of ids) {
      if (!known.includes(Number(n))) throw new Error(`there is no case ${n}`);
      if (l.issues[n]) throw new Error(`case ${n} is already ${l.issues[n]}`);
    }
    for (const n of ids) l.pending[n] = new Date().toISOString();
  });

const add = (root, id, args) =>
  update(root, id, (l) => {
    for (const [n, key] of pairs(args)) {
      if (l.issues[n] && l.issues[n] !== key) throw new Error(`case ${n} is already ${l.issues[n]}`);
      const other = Object.keys(l.issues).find((o) => o !== n && l.issues[o] === key);
      if (other) throw new Error(`${key} is already used by case ${other}`);
      l.issues[n] = key;
      delete l.pending[n];
    }
  });

const release = (root, id, ids) => update(root, id, (l) => ids.forEach((n) => delete l.pending[n]));

module.exports = { read, linked, claim, add, release };
