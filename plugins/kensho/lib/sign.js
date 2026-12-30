'use strict';
// Records that gate work (the approval and the run records) carry an HMAC, so a record that was
// written by hand instead of by the command that owns it is not accepted. The key lives outside
// the project. A stack pack signs its run record the same way: see guides/packs.md.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const keyDir = () => path.join(os.homedir(), '.config', 'kensho');
const keyFile = () => path.join(keyDir(), 'key');

/** This computer's key, created on first use. */
function key() {
  try {
    return fs.readFileSync(keyFile(), 'utf8').trim();
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  fs.mkdirSync(keyDir(), { recursive: true, mode: 0o700 });
  try {
    fs.writeFileSync(keyFile(), `${crypto.randomBytes(32).toString('hex')}\n`, { mode: 0o600, flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  return fs.readFileSync(keyFile(), 'utf8').trim();
}

const hmac = (text) => crypto.createHmac('sha256', key()).update(text).digest('hex');

function same(a, b) {
  const [x, y] = [Buffer.from(String(a)), Buffer.from(String(b))];
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** The signature of a record: every field but `sig`, as JSON in the order written. */
function sigOf(record) {
  const { sig, ...rest } = record;
  return hmac(JSON.stringify(rest));
}

const valid = (record) => Boolean(record && typeof record.sig === 'string' && same(record.sig, sigOf(record)));

module.exports = { keyDir, keyFile, hmac, same, sigOf, valid };
