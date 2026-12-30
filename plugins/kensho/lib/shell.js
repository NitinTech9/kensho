'use strict';
// A rough reading of a shell command, for the guard: the separate commands in it, each with its
// words (quotes removed, simple variables filled in) and the folder it runs in. It is not a shell.
// It is close enough that an ordinary rephrasing of a command reads the same.
const path = require('path');

/** Words of a command line. Separators and redirects outside quotes come back as { op }. */
function lex(cmd) {
  const out = [];
  let word = null;
  let quote = null;
  const end = () => {
    if (word !== null) out.push(word);
    word = null;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < cmd.length) word += cmd[++i];
      else word += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      word = word || '';
    } else if (c === '\\' && i + 1 < cmd.length) {
      word = (word || '') + (cmd[i + 1] === '\n' ? '' : cmd[i + 1]);
      i++;
    } else if (/\s/.test(c)) {
      end();
      if (c === '\n') out.push({ op: ';' });
    } else if (c === '$' && cmd[i + 1] === '(') {
      end();
      out.push({ op: '(' });
      i++;
    } else if (';|&()`'.includes(c)) {
      end();
      if (c === '&' && cmd[i + 1] === '>') {
        out.push({ op: '>' });
        i++;
      } else out.push({ op: c });
    } else if (c === '>' || c === '<') {
      if (c === '>' && word !== null && /^\d+$/.test(word)) word = null;
      end();
      if (cmd[i + 1] === c) i++;
      if (c === '>' && cmd[i + 1] === '&') {
        i++;
        while (/[\d-]/.test(cmd[i + 1] || '')) i++;
      } else out.push({ op: c });
    } else word = (word || '') + c;
  }
  end();
  return out;
}

const fill = (w, vars) => w.replace(/\$\{?(\w+)\}?/g, (all, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : all));

/** [{ verb, words, writes, set, cwd }]: each command, the files it redirects output to, the variables set for it, and where it runs. */
function commands(cmd, cwd, depth = 0) {
  const out = [];
  const vars = {};
  let here = cwd;
  let cur = { words: [], writes: [] };
  const close = () => {
    let words = cur.words.map((w) => fill(w, vars));
    const writes = cur.writes.map((w) => fill(w, vars));
    cur = { words: [], writes: [] };
    const set = [];
    while (words.length && /^\w+=/.test(words[0])) {
      const eq = words[0].indexOf('=');
      if (words.length === 1) vars[words[0].slice(0, eq)] = words[0].slice(eq + 1);
      set.push(words[0]);
      words = words.slice(1);
    }
    while (words.length > 1 && /^(sudo|command|env|time|nohup|exec|xargs|then|do|else|if|while|!|\{)$/.test(words[0])) words = words.slice(1);
    if (!words.length && !writes.length && !set.length) return;
    const verb = path.basename(words[0] || '');
    const at = here;
    if (verb === 'cd' || verb === 'pushd') here = path.resolve(here, (words[1] || '~').replace(/^~(?=\/|$)/, process.env.HOME || '~'));
    out.push({ verb, words, writes, set, cwd: at });
    const script = /^(sh|bash|zsh|dash|eval)$/.test(verb) && depth < 2 ? (verb === 'eval' ? words.slice(1).join(' ') : words[words.indexOf('-c') + 1]) : null;
    if (script && (verb === 'eval' || words.includes('-c'))) out.push(...commands(script, at, depth + 1));
  };
  let redirect = false;
  for (const t of lex(cmd)) {
    if (typeof t === 'string') {
      if (redirect) cur.writes.push(t);
      else cur.words.push(t);
      redirect = false;
    } else if (t.op === '>') redirect = true;
    else if (t.op === '<') redirect = false;
    else close();
  }
  close();
  return out;
}

module.exports = { commands };
