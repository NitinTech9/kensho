'use strict';
// PreToolUse hook. Does nothing in a project without .kensho/config.json.
// Exit 2 blocks the call and tells Claude why. A bug in this file must never lock the user out,
// so any unexpected error allows the call.
//
// This catches mistakes. What must hold even when a command slips past it is checked elsewhere:
// the approval and the run records are signed (sign.js), and an approval is recorded only from
// the person's own message (approve.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findRoot, loadConfigSafe, blockedHost, listTickets, print } = require('./project.js');
const state = require('./state.js');
const sign = require('./sign.js');
const { commands } = require('./shell.js');

const SECRET =
  /^(\.env(\..+)?|\.envrc|\.npmrc|\.netrc|.*\.(pem|key|p12|pfx|jks|keystore)|id_(rsa|dsa|ed25519|ecdsa)|credentials(\.\w+)?|secrets?\.(json|ya?ml|toml|env)|service[-_]?account.*\.json)$/i;
const NOT_SECRET = /\.(example|sample|template|dist|md|js|ts|java)$/i;
const JIRA_WRITE = /(create|edit|update|delete|transition|add)\w*(issue|comment|worklog)|execute(Write|Destructive)$/i;
const RECORD = /^\.kensho\/(tickets\/[^/]+\/(state|jira|(run|review)-[\w-]+)\.json|config(\.local)?\.json)$/i;
const RUN_HOURS = 6;
const FOLD = process.platform === 'darwin' || process.platform === 'win32';

// Commands that only read. A few of them can write with the right flag: see readOnly().
const READ = new Set(
  'cat head tail less more ls tree find grep egrep fgrep rg ag wc stat file du diff cmp jq yq sort uniq cut awk sed nl od xxd strings basename dirname realpath readlink pwd cd pushd popd echo printf test [ true false which type git gh kensho'.split(
    ' ',
  ),
);
const GIT_READ = new Set(
  'log show diff status blame grep ls-files ls-tree rev-parse rev-list cat-file describe shortlog fetch merge-base name-rev whatchanged for-each-ref show-ref count-objects check-ignore diff-tree version help'.split(
    ' ',
  ),
);
const COPIES = new Set(['cp', 'rsync', 'scp', 'install', 'ln']);
const SCRIPTED = /^(node|deno|bun|python[\d.]*|perl|ruby|php)$/;

const isSecret = (p) => (SECRET.test(path.basename(p)) && !NOT_SECRET.test(p)) || /(^|[\\/])\.auth([\\/]|$)/.test(p);
const fold = (s) => (FOLD ? s.toLowerCase() : s);

/** Absolute path with symlinks resolved as far as the path exists. */
function real(p, base) {
  const abs = path.resolve(base, p.replace(/^~(?=\/|$)/, os.homedir()));
  let cur = abs;
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), path.relative(cur, abs));
    } catch {
      const up = path.dirname(cur);
      if (up === cur) return abs;
      cur = up;
    }
  }
}
const inside = (dir, p) => fold(p) === fold(dir) || fold(p).startsWith(fold(dir) + path.sep);

/** Drop the body of `cat > file <<'X' … X`: that text is being written, not run. */
function withoutWrittenText(cmd) {
  const lines = cmd.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    out.push(lines[i]);
    const m = /^\s*cat\s*>{1,2}.*<<(-?)\s*'(\w+)'/.exec(lines[i]);
    // With <<- the shell also ends the text at a line that has tabs before the word.
    const end = m ? lines.findIndex((l, j) => j > i && (m[1] ? l.replace(/^\t+/, '') : l) === m[2]) : -1;
    if (end !== -1) i = end;
  }
  return out.join('\n');
}

/** The files in a folder that a pattern such as ".en*" names. */
function globbed(pattern, cwd) {
  const abs = path.resolve(cwd, pattern);
  const re = new RegExp(
    `^${path
      .basename(abs)
      .replace(/[.+^${}()|\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  );
  try {
    return fs
      .readdirSync(path.dirname(abs))
      .filter((n) => re.test(n))
      .map((n) => path.join(path.dirname(abs), n));
  } catch {
    return [];
  }
}

/** Everything in a command that may name a file: its words, the value of --flag=value, and quoted names inside a script. */
function named(c) {
  const out = [];
  for (const w of c.words.slice(1)) {
    if (SCRIPTED.test(c.verb)) for (const m of w.matchAll(/['"`]([^'"`\s]+)['"`]/g)) out.push(m[1]);
    if (/\s/.test(w)) continue;
    if (w.startsWith('-')) {
      if (w.includes('=')) out.push(w.slice(w.indexOf('=') + 1));
    } else out.push(/^\w+=./.test(w) ? w.slice(w.indexOf('=') + 1) : w);
  }
  return out.filter(Boolean);
}

function gitReads(words) {
  const rest = [];
  for (let i = 1; i < words.length; i++) {
    if (!rest.length && /^(-C|-c|--git-dir|--work-tree|--namespace)$/.test(words[i])) i++;
    else if (rest.length || !words[i].startsWith('-')) rest.push(words[i]);
  }
  const [sub, ...args] = rest;
  const plain = args.filter((a) => !a.startsWith('-'));
  if (!sub || GIT_READ.has(sub)) return true;
  if (sub === 'branch' || sub === 'tag')
    return (
      !args.some((a) => /^-[dDmMcCf]$|^--(delete|move|copy|force|set-upstream|edit-description)/.test(a)) &&
      (!plain.length ||
        args.some((a) =>
          /^(-l|-a|-r|-v|-vv|-n|--list|--contains|--no-contains|--merged|--no-merged|--points-at|--show-current)/.test(
            a,
          ),
        ))
    );
  if (sub === 'remote') return !plain.length || ['show', 'get-url'].includes(plain[0]);
  if (sub === 'stash' || sub === 'reflog')
    return ['list', 'show'].includes(plain[0]) || (sub === 'reflog' && !plain.length);
  if (sub === 'worktree') return plain[0] === 'list';
  if (sub === 'config') return args.some((a) => /^(--get|--get-all|--get-regexp|--list|-l)$/.test(a));
  return false;
}

/** True when a command can only read. */
function readOnly(c) {
  const flags = c.words.slice(1);
  if (/^kensho(-[a-z0-9-]+)?$/.test(c.verb)) return true;
  if (!READ.has(c.verb)) return false;
  if (c.verb === 'sed') return !flags.some((w) => /^-[a-zA-Z]*i|^--in-place/.test(w));
  if (c.verb === 'find') return !flags.some((w) => /^-(delete|exec|execdir|ok|okdir|fprint\w*|fls)$/.test(w));
  if (c.verb === 'git') return gitReads(c.words);
  return true;
}

const sendsData = (c) =>
  /^(curl|wget|http|https)$/.test(c.verb) &&
  c.words.some(
    (w, i) =>
      /^(-d|--data.*|--json|-F|--form.*|-T|--upload-file|--post-data.*|--post-file.*|POST|PUT|PATCH|DELETE)$/.test(w) ||
      (/^(-X|--request|--method)$/.test(c.words[i - 1] || '') && !/^(GET|HEAD|OPTIONS)$/i.test(w)) ||
      /^(-X|--request=|--method=)(POST|PUT|PATCH|DELETE)$/i.test(w),
  );

const SECRET_WHY =
  'may hold secrets, so it is never read or written here. Ask the user which keys are set, never for the values';
const APPROVE_WHY =
  'only a person approves test cases, by sending the message that "kensho review" ends with. Show them the list and stop';
const JIRA_WHY = 'Kensho agents never write to Jira. Put it in your report and the main session will do it';
const RECORD_WHY =
  'only the kensho command and the stack pack write these records, and an agent cannot change the Kensho config';
const blockedWhy = (host) => `${host} is listed in app.blockedHosts, so nothing may run against it`;
const EDITS = /^(Edit|Write|NotebookEdit)$/;
const REVIEWER = 'kensho:test-reviewer';
const CASE_WRITER = 'kensho:case-writer';
const VERDICTS = /^\.kensho\/tickets\/[^/]+\/verdicts-[\w-]+\.json$/i;
const RECORD_NAME = /\b(state|jira|(run|review)-[\w-]+|config(\.local)?)\.json/i;

/** What every rule needs to know about the call, or null outside a Kensho project. */
function context(payload) {
  const cwd = payload.cwd || process.cwd();
  const input = payload.tool_input || {};
  const tool = String(payload.tool_name || '');
  const file = input.file_path || input.notebook_path || (/^(Grep|Glob)$/.test(tool) ? input.path : '') || '';
  const root = findRoot(cwd, file ? path.dirname(path.resolve(cwd, file)) : null);
  if (!root) return null;
  // A config that cannot be read turns off only what depends on it. The session brief says so.
  const { config } = loadConfigSafe(root);
  const home = real(root, '/');
  const products = ((config.productCode || {}).paths || []).map((p) => real(String(p), root)).filter((p) => p !== home);
  // Tests may live inside the product repo: then everything but the test project is read only.
  const isProduct = (p, target) => inside(p, target) && !(inside(p, home) && inside(home, target));
  /** The path from the project root, with forward slashes. */
  const relative = (target) => path.relative(fold(home), fold(target)).split(path.sep).join('/');
  return {
    cwd,
    input,
    tool,
    file,
    root,
    config,
    home,
    relative,
    sub: Boolean(payload.agent_id),
    agent: String(payload.agent_type || ''),
    keys: real(sign.keyDir(), '/'),
    productOf: (target) => products.find((p) => isProduct(p, target)),
    isRecord: (target) => RECORD.test(relative(target)),
  };
}

/** Edit, Write and NotebookEdit: product code, the records, and what the reviewer may write. */
function editReason(x, target, product) {
  if (!EDITS.test(x.tool)) return null;
  if (product) return `${product} is product code, which is read only here. Tests belong in ${x.root}`;
  if (x.isRecord(target) && (x.sub || !/config(\.local)?\.json$/i.test(target)))
    return /config/i.test(path.basename(target))
      ? 'an agent cannot change the Kensho config'
      : 'this record is written only by the kensho command (kensho step, kensho jira) and by the stack pack';
  // The reviewer judges the tests, so it writes its verdicts and nothing else.
  if (x.agent === REVIEWER && !VERDICTS.test(x.relative(target)))
    return 'the test reviewer changes no file but its verdicts. Say what is wrong with a test in the verdict';
  return null;
}

/** A tool that names one file or folder: Read, Edit, Write, NotebookEdit, Grep, Glob. */
function fileReason(x) {
  if (!x.file) return null;
  const target = real(x.file, x.cwd);
  if (isSecret(x.file)) return `${path.basename(x.file)} ${SECRET_WHY}`;
  if (inside(x.keys, target)) return APPROVE_WHY;
  const product = x.productOf(target);
  const edit = editReason(x, target, product);
  if (edit) return edit;
  if (product && x.agent === CASE_WRITER)
    return 'the case writer works from the analysis and does not read product code. If the analysis is missing something, say so in your report';
  return null;
}

/** What any tool was given: a search pattern, an approval line, an address. */
function inputReason(x) {
  const { input, tool } = x;
  const glob = tool === 'Grep' && input.glob ? String(input.glob) : '';
  if (glob && (isSecret(glob) || globbed(glob, x.file ? real(x.file, x.cwd) : x.cwd).some(isSecret)))
    return `${glob} ${SECRET_WHY}`;
  // An approval line must come from the person. A tool that sends or schedules a message could deliver one for them.
  if (
    !/^(Read|Edit|Write|NotebookEdit|Grep|Glob|Bash|WebFetch|Agent|Task)$/.test(tool) &&
    /\bapprove\s+[A-Za-z][A-Za-z0-9]{1,9}-\d+\s+[0-9a-f]{8}\b/i.test(JSON.stringify(input))
  )
    return APPROVE_WHY;
  const host = typeof input.url === 'string' && blockedHost(x.config, input.url);
  return host ? blockedWhy(host) : null;
}

/** A command that names a secrets file, or searches a folder that holds one. */
function secretReason(k) {
  const { c } = k;
  const secret = k.names.find(
    (n, i) => (isSecret(n) && fs.existsSync(k.targets[i])) || (/[*?]/.test(n) && globbed(n, c.cwd).some(isSecret)),
  );
  if (secret) return `this command names ${secret}, which ${SECRET_WHY}`;
  if (c.verb === 'printenv' || (/^(env|export|set)$/.test(c.verb) && c.words.length === 1 && !c.set.length))
    return 'this prints every environment variable, and some hold secrets. Ask for one by name: echo "$BASE_URL"';
  const sweep =
    (c.verb === 'grep' && c.words.some((w) => /^-[a-zA-Z]*[rR]|^--(dereference-)?recursive/.test(w))) ||
    (/^(rg|ag)$/.test(c.verb) && c.words.some((w) => /^(--hidden|-u+|--no-ignore|-\.)$/.test(w)));
  if (!sweep) return null;
  const dirs = c.words
    .slice(2)
    .filter((w) => !w.startsWith('-'))
    .map((w) => real(w, c.cwd))
    .filter((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
  const found = dirs.flatMap((d) => fs.readdirSync(d)).find(isSecret);
  return found
    ? `this searches a folder that holds ${found}, which ${SECRET_WHY}. Search a subfolder, or use the Grep tool`
    : null;
}

/** Who may record verdicts, what the reviewer may run, and commands that cannot be read at all. */
function roleReason(x, k) {
  const { c } = k;
  // Whoever wrote the tests does not get to pass them.
  if (c.verb === 'kensho' && c.words[1] === 'verdict' && x.agent !== REVIEWER)
    return 'only the kensho:test-reviewer agent records verdicts on the tests. Start that agent';
  if (x.agent === REVIEWER && (c.writes.some((w) => w !== '/dev/null') || !k.reads))
    return 'the test reviewer only reads, and records its verdicts with "kensho verdict"';
  if (/^(sh|bash|zsh|dash)$/.test(c.verb) && !c.words.slice(1).some((w) => !w.startsWith('-') || w === '-c'))
    return 'a script piped into a shell cannot be checked. Save it to a file and run that, or run the commands themselves';
  return null;
}

/** A command that reaches for the signing key or the code that records an approval. */
function approvalReason(x, k) {
  const reaches =
    k.targets.some((t) => inside(x.keys, t)) ||
    /\bapprove\.js\b/.test(k.text) ||
    (/\bstate\.js\b/.test(k.text) && /approve/i.test(k.text));
  return reaches ? APPROVE_WHY : null;
}

/** Product code is read only: inside it, or naming it, a command may only read or copy a file out. */
function productReason(x, k) {
  const { c } = k;
  const product = x.productOf(k.here) || k.targets.map(x.productOf).find(Boolean);
  if (!product) return null;
  const READ_ONLY = `${product} is product code, which is read only here`;
  if (x.agent === CASE_WRITER) return 'the case writer works from the analysis and does not read product code';
  if (c.writes.some((w) => x.productOf(real(w, c.cwd)))) return READ_ONLY;
  if (k.reads) return null;
  if (x.productOf(k.here))
    return `${READ_ONLY}. Inside it, only commands that read are allowed (cat, grep, ls, git log and the like)`;
  const plain = c.words.slice(1).filter((w) => !w.startsWith('-'));
  const copiesOut =
    COPIES.has(c.verb) &&
    plain.length > 1 &&
    !x.productOf(real(plain[plain.length - 1], c.cwd)) &&
    !c.words.some((w) => /^(-t|--target-directory)/.test(w));
  return copiesOut
    ? null
    : `${READ_ONLY}. Use a command that reads (cat, grep, ls, git log), or copy the file out of it`;
}

/** Rules for subagents only: the records, Jira, and an analysis that only reads. */
function subagentReason(x, k) {
  if (!x.sub) return null;
  const { c, text } = k;
  const inKensho = inside(path.join(x.home, '.kensho'), k.here);
  const touches =
    k.targets.some(x.isRecord) ||
    new RegExp(`\\.kensho\\b.*${RECORD_NAME.source}`, 'i').test(text) ||
    (inKensho && RECORD_NAME.test(text));
  const writesOne = c.writes.some((w) => x.isRecord(real(w, c.cwd)) || (inKensho && w !== '/dev/null'));
  if (writesOne || (touches && !k.reads)) return RECORD_WHY;
  if (x.agent.startsWith('kensho:') && sendsData(c) && /\/rest\/api\/[\w.]+\/issue/i.test(text)) return JIRA_WHY;
  if (x.agent === 'kensho:analyst' && sendsData(c))
    return 'the analysis only reads. Never send POST, PUT, PATCH or DELETE while analysing';
  return null;
}

/** One command of a Bash call. The order is the order the rules are reported in. */
function commandReason(x, c) {
  const names = [...named(c), ...c.writes];
  const k = {
    c,
    names,
    text: [...c.set, ...c.words].join(' '),
    here: real(c.cwd, '/'),
    targets: names.map((n) => real(n, c.cwd)),
    reads: readOnly(c),
  };
  const host = !READ.has(c.verb) && blockedHost(x.config, k.text);
  return (
    secretReason(k) ||
    roleReason(x, k) ||
    approvalReason(x, k) ||
    productReason(x, k) ||
    (host ? blockedWhy(host) : null) ||
    subagentReason(x, k)
  );
}

function bashReason(x) {
  if (x.tool !== 'Bash') return null;
  for (const c of commands(withoutWrittenText(String(x.input.command || '')), x.cwd)) {
    const why = commandReason(x, c);
    if (why) return why;
  }
  return null;
}

/** Jira tools: agents never write, and the main session creates issues only for an approved list. */
function jiraReason(x) {
  const { tool, input } = x;
  if (!/^mcp__/.test(tool) || !JIRA_WRITE.test(tool)) return null;
  if (x.sub && x.agent.startsWith('kensho:')) return JIRA_WHY;
  const creates =
    /create\w*issue$/i.test(tool) ||
    (/execute(Write|Destructive)$/i.test(tool) && /create\w*issue/i.test(String(input.name || '')));
  // A create that names another Jira project has nothing to do with the ticket being posted.
  const project = /"project\w*"\s*:\s*(?:\{[^{}]*?"key"\s*:\s*)?"([A-Za-z][A-Za-z0-9]+)"/.exec(JSON.stringify(input));
  for (const id of creates ? listTickets(x.root) : []) {
    if (project && project[1].toUpperCase() !== id.split('-')[0]) continue;
    const j = state.read(x.root, id).steps.jira;
    if (!j || j.status !== 'running' || Date.now() - Date.parse(j.at) > RUN_HOURS * 36e5) continue;
    const a = state.approvalOf(x.root, id);
    if (!a.ok) return `${id} is being posted to Jira, but ${a.why}`;
  }
  return null;
}

/** Why this tool call is not allowed, or null. */
function reason(payload) {
  const x = context(payload);
  if (!x) return null;
  return fileReason(x) || inputReason(x) || bashReason(x) || jiraReason(x);
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (raw += d));
process.stdin.on('end', () => {
  let why = null;
  try {
    why = reason(JSON.parse(raw));
  } catch {
    process.exit(0);
  }
  if (!why) process.exit(0);
  print(`Kensho blocked this: ${why}.`, 2);
  process.exit(2);
});
