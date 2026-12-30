'use strict';
// PreToolUse hook. Does nothing in a project without .kensho/config.json.
// Exit 2 blocks the call and tells Claude why. A bug in this file must never lock the user out,
// so any unexpected error allows the call.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findRoot, loadConfig, listTickets, print } = require('./project.js');
const state = require('./state.js');

const SECRET = /^(\.env(\..+)?|.*\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|credentials(\.\w+)?|secrets?\.(json|ya?ml|toml|env))$/i;
const NOT_SECRET = /\.(example|sample|template|dist|md|js|ts|java)$/i;
const GIT_WRITE = /\bgit\b[^|;&]*\s(commit|push|checkout|switch|reset|stash|merge|rebase|clean|restore|add|rm|apply|pull|cherry-pick)\b/;
const SHELL_WRITE = /(^|[\s;|&(])(rm|mv|tee|touch|mkdir|truncate|patch)\s|\bsed\s+-i/;
const JIRA_WRITE = /(create|edit|update|delete|transition|add)\w*(issue|comment|worklog)|execute(Write|Destructive)$/i;
const RECORD = String.raw`[^\s|;&<>]*\b(?:state|jira|run-\w+)\.json`;
const RECORD_WRITE = new RegExp(`>\\s*["']?${RECORD}|\\b(?:rm|mv|cp|tee|truncate|sed\\s+-i\\S*)\\s[^|;&]*${RECORD}|writeFile[\\s\\S]*${RECORD}|${RECORD}[\\s\\S]*writeFile`);
const RUN_HOURS = 6;

const isSecret = (p) => SECRET.test(path.basename(p)) && !NOT_SECRET.test(p);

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
const inside = (dir, p) => p === dir || p.startsWith(dir + path.sep);
const words = (cmd) => cmd.split(/[\s"'`=;|&<>()]+/).filter(Boolean);

/** Drop the body of `cat > file <<'X' … X`: that text is being written, not run. */
const withoutWrittenText = (cmd) => cmd.replace(/^(\s*cat\s*>{1,2}[^\n]*<<-?\s*'(\w+)'[^\n]*)\n[\s\S]*?\n\2(?=\n|$)/gm, '$1');

function reason(payload) {
  const cwd = payload.cwd || process.cwd();
  const root = findRoot(process.env.CLAUDE_PROJECT_DIR || cwd);
  if (!root) return null;
  const config = loadConfig(root);
  const input = payload.tool_input || {};
  const tool = String(payload.tool_name || '');
  const sub = Boolean(payload.agent_id);
  const file = input.file_path || input.notebook_path || (tool === 'Grep' ? input.path : '') || '';
  const cmd = tool === 'Bash' ? withoutWrittenText(String(input.command || '')) : '';
  const home = real(root, '/');
  const products = ((config.productCode || {}).paths || []).map((p) => real(p, root)).filter((p) => p !== home);
  // Tests may live inside the product repo: then everything but the test project is read only.
  const isProduct = (p, target) => inside(p, target) && !(inside(p, home) && inside(home, target));

  if (file && isSecret(file)) return `${path.basename(file)} may hold secrets, so it is never read or written here. Ask the user which keys are set, never for the values`;
  const secret = words(cmd).find(isSecret);
  if (secret) return `this command names ${secret}, which may hold secrets`;

  if (file && /^(Edit|Write|NotebookEdit)$/.test(tool)) {
    const target = real(file, cwd);
    const hit = products.find((p) => isProduct(p, target));
    if (hit) return `${hit} is product code, which is read only here. Tests belong in ${root}`;
    const rel = path.relative(home, target).split(path.sep).join('/');
    if (/^\.kensho\/tickets\/[^/]+\/(state|jira|run-\w+)\.json$/.test(rel)) return 'this record is written only by the kensho command (kensho step, kensho approve, kensho jira)';
    if (sub && /^\.kensho\/config(\.local)?\.json$/.test(rel)) return 'an agent cannot change the Kensho config';
  }

  if (cmd) {
    const paths = [real(cwd, '/'), ...words(cmd).filter((w) => /[/~]/.test(w)).map((w) => real(w, cwd))];
    const touched = products.find((p) => paths.some((d) => isProduct(p, d)));
    if (touched) {
      const redirects = [...cmd.matchAll(/>{1,2}\s*["']?([^\s"';|&]+)/g)].map((m) => real(m[1], cwd));
      const copyTo = (cmd.match(/\bcp\b[^|;&]*\s["']?([^\s"';|&]+)["']?\s*(?:$|[;|&])/) || [])[1];
      if (GIT_WRITE.test(cmd) || SHELL_WRITE.test(cmd) || redirects.some((t) => isProduct(touched, t)) || (copyTo && isProduct(touched, real(copyTo, cwd)))) return `${touched} is product code, which is read only here`;
    }
    const host = ((config.app || {}).blockedHosts || []).find((h) => h && cmd.toLowerCase().includes(String(h).toLowerCase()));
    if (host) return `${host} is listed in app.blockedHosts, so nothing may run against it`;
    if (sub && RECORD_WRITE.test(cmd)) return 'only the kensho command writes these records';
    if (/\b(kensho|cli\.js)\b["']?\s+approve\b/.test(cmd)) {
      if (sub) return 'only a person can approve test cases. Stop here and report what needs approval';
      return { ask: 'Approve these test cases? Say yes only if you have read the list and agree with it.' };
    }
  }

  if (/^mcp__/.test(tool) && JIRA_WRITE.test(tool)) {
    if (sub && String(payload.agent_type || '').startsWith('kensho:')) return 'Kensho agents never write to Jira. Put it in your report and the main session will do it';
    if (/create\w*issue$/i.test(tool)) {
      for (const id of listTickets(root)) {
        const j = state.read(root, id).steps.jira;
        if (!j || j.status !== 'running' || Date.now() - Date.parse(j.at) > RUN_HOURS * 36e5) continue;
        const a = state.approvalOf(root, id);
        if (!a.ok) return `${id} is being posted to Jira, but ${a.why}`;
      }
    }
  }
  return null;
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
  if (why.ask) {
    print(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: why.ask } }));
    process.exit(0);
  }
  print(`Kensho blocked this: ${why}.`, 2);
  process.exit(2);
});
