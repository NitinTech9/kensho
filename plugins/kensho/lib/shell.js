'use strict';
// A rough reading of a shell command, for the guard: the separate commands in it, each with its
// words (quotes removed, simple variables filled in) and the folder it runs in. It is not a shell.
// It is close enough that an ordinary rephrasing of a command reads the same.
const path = require('path');

const end = (s) => {
  if (s.word !== null) s.out.push(s.word);
  s.word = null;
};

/** One character inside quotes. */
function quoted(s) {
  const c = s.cmd[s.i];
  if (c === s.quote) s.quote = null;
  else if (c === '\\' && s.quote === '"' && s.i + 1 < s.cmd.length) s.word += s.cmd[++s.i];
  else s.word += c;
}

/** ; | & ( ) and the backtick end a command. "&>" is a redirect. */
function separator(s, c) {
  end(s);
  if (c === '&' && s.cmd[s.i + 1] === '>') {
    s.out.push({ op: '>' });
    s.i++;
  } else s.out.push({ op: c });
}

/** > >> < << and 2>&1. A number before ">" is a file descriptor, not a word. */
function redirect(s, c) {
  if (c === '>' && s.word !== null && /^\d+$/.test(s.word)) s.word = null;
  end(s);
  if (s.cmd[s.i + 1] === c) s.i++;
  if (c === '>' && s.cmd[s.i + 1] === '&') {
    s.i++;
    while (/[\d-]/.test(s.cmd[s.i + 1] || '')) s.i++;
  } else s.out.push({ op: c });
}

/** One character outside quotes. */
function unquoted(s) {
  const c = s.cmd[s.i];
  const next = s.cmd[s.i + 1];
  if (c === '"' || c === "'") {
    s.quote = c;
    s.word = s.word || '';
  } else if (c === '\\' && next !== undefined) {
    s.word = (s.word || '') + (next === '\n' ? '' : next);
    s.i++;
  } else if (/\s/.test(c)) {
    end(s);
    if (c === '\n') s.out.push({ op: ';' });
  } else if (c === '$' && next === '(') {
    end(s);
    s.out.push({ op: '(' });
    s.i++;
  } else if (';|&()`'.includes(c)) separator(s, c);
  else if (c === '>' || c === '<') redirect(s, c);
  else s.word = (s.word || '') + c;
}

/** Words of a command line. Separators and redirects outside quotes come back as { op }. */
function lex(cmd) {
  const s = { cmd, i: 0, out: [], word: null, quote: null };
  for (; s.i < cmd.length; s.i++) {
    if (s.quote) quoted(s);
    else unquoted(s);
  }
  end(s);
  return s.out;
}

const fill = (w, vars) =>
  w.replace(/\$\{?(\w+)\}?/g, (all, name) => (Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : all));

/** The script a command hands to another shell: the words of "eval", or what follows "sh -c". */
function scriptOf(verb, words) {
  if (verb === 'eval') return words.slice(1).join(' ');
  if (/^(sh|bash|zsh|dash)$/.test(verb) && words.includes('-c')) return words[words.indexOf('-c') + 1];
  return null;
}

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
    while (words.length > 1 && /^(sudo|command|env|time|nohup|exec|xargs|then|do|else|if|while|!|\{)$/.test(words[0]))
      words = words.slice(1);
    if (!words.length && !writes.length && !set.length) return;
    const verb = path.basename(words[0] || '');
    const at = here;
    if (verb === 'cd' || verb === 'pushd')
      here = path.resolve(here, (words[1] || '~').replace(/^~(?=\/|$)/, process.env.HOME || '~'));
    out.push({ verb, words, writes, set, cwd: at });
    const script = depth < 2 ? scriptOf(verb, words) : null;
    if (script) out.push(...commands(script, at, depth + 1));
  };
  let redirected = false;
  for (const t of lex(cmd)) {
    if (typeof t === 'string') {
      if (redirected) cur.writes.push(t);
      else cur.words.push(t);
      redirected = false;
    } else if (t.op === '>') redirected = true;
    else if (t.op === '<') redirected = false;
    else close();
  }
  close();
  return out;
}

module.exports = { commands };
