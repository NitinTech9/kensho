'use strict';
// Text checks on Playwright test files. An error is something that makes a test unable to fail,
// unreliable, or unsafe to share. `now: true` rules are also checked right after a file is written.

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** The source with comments blanked, and again with strings blanked too. Offsets do not move. */
function mask(src) {
  const token = /\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`/g;
  const isComment = (t) => t.startsWith('//') || t.startsWith('/*');
  return {
    code: src.replace(token, (t) => (isComment(t) ? blank(t) : t)),
    bare: src.replace(token, (t) => (isComment(t) ? blank(t) : t[0] + blank(t.slice(1, -1)) + t[t.length - 1])),
  };
}

/** Text from the bracket at `open` to its partner, in source with strings blanked. */
function block(bare, open) {
  const pair = { '(': ')', '{': '}' };
  const [a, b] = [bare[open], pair[bare[open]]];
  let depth = 0;
  for (let i = open; i < bare.length; i++) {
    if (bare[i] === a) depth++;
    else if (bare[i] === b && --depth === 0) return bare.slice(open, i + 1);
  }
  return bare.slice(open);
}

const PAGE_ACTION =
  'goto|click|dblclick|fill|press|check|uncheck|selectOption|setInputFiles|hover|waitForURL|waitForResponse|reload|pressSequentially|dragTo';
const WEB_FIRST =
  'toBeVisible|toBeHidden|toBeEnabled|toBeDisabled|toBeChecked|toBeEditable|toBeEmpty|toBeFocused|toHaveText|toContainText|toHaveValue|toHaveValues|toHaveCount|toHaveURL|toHaveTitle|toHaveAttribute|toHaveClass|toBeOK|toPass';

const RULES = [
  {
    id: 'only',
    now: true,
    re: /\b(?:test|it|describe)(?:\.describe)?(?:\.\w+)*\.only\b/g,
    say: '".only" stops every other test from running',
  },
  { id: 'pause', now: true, re: /\bpage\.pause\s*\(/g, say: 'page.pause() stops the run' },
  {
    id: 'fixed-wait',
    now: true,
    re: /\bwaitForTimeout\s*\(|(?<!\b(?:test|testInfo)\.)\bsetTimeout\s*\(/g,
    say: 'wait for what the user sees, such as expect(locator).toBeVisible(), not for a fixed time',
  },
  {
    id: 'network-idle',
    now: true,
    re: /networkidle/g,
    raw: true,
    say: '"networkidle" is unreliable. Wait for something on the page',
  },
  {
    id: 'accepts-5xx',
    now: true,
    re: /(?<!\bnot\s*\.\s*)\bto(?:Be|Equal|StrictEqual|Contain)\s*\(\s*5\d\d\s*\)|\[[^\]\n]*\b5\d\d\b[^\]\n]*\]\s*\)?\s*\.?\s*(?:toContain|includes)/g,
    say: 'a 5xx is a bug, never an expected result',
  },
  {
    id: 'loose-status',
    now: true,
    re: /\[\s*[1-5]\d\d\s*(?:,\s*[1-5]\d\d\s*)+\]\s*\)?\s*\.\s*(?:toContain|includes)|status\w*(?:\(\))?\s*\)+\s*\.\s*(?:not\b|toBeLess|toBeGreater|toMatch|toBeTruthy|toBeDefined)|status\w*(?:\(\))?\s*[<>]|\.ok\(\)\s*\)|\.toBeOK\s*\(/g,
    say: 'assert one exact status code',
  },
  {
    id: 'secret',
    now: true,
    re: /\b(?:password|passwd|secret|token|apiKey|api_key)\b['"]?\s*[:=]\s*(['"`])(?!\1)(?!\$\{)(?![^'"`\n]*(?:wrong|invalid|incorrect|expired|bad|fake|dummy|not-a-real|example|placeholder))[^'"`\n]{4,}\1/gi,
    raw: true,
    say: 'read sign-in details from process.env, never from the test file',
  },
  {
    id: 'blank-skip',
    re: /\btest\.(?:skip|fixme)\s*\(\s*(?:true\s*)?\)/g,
    say: 'say why: test.skip(condition, "reason")',
  },
  {
    id: 'skipped-test',
    re: /\b(?:test|it)\.(?:skip|fixme)\s*\(\s*['"`]|\bdescribe\.(?:skip|fixme)\s*\(/g,
    say: 'a skipped test proves nothing. For a known bug use test.fail(true, "reason"). For missing data use test.skip(condition, "reason") inside the test',
  },
  {
    id: 'missing-await',
    re: new RegExp(
      `^[ \\t]*expect(?:\\.soft)?\\s*\\((?:[^()\\n]|\\([^()\\n]*\\))*\\)\\s*(?:\\.not)?\\s*\\.(?:${WEB_FIRST})\\s*\\(`,
      'gm',
    ),
    say: 'this check needs "await", otherwise it can never fail the test',
  },
  {
    id: 'missing-await',
    re: new RegExp(`^[ \\t]*page\\b[^\\n=;]*\\.(?:${PAGE_ACTION})\\s*\\(`, 'gm'),
    say: 'this action needs "await"',
  },
  {
    id: 'xpath',
    re: /locator\s*\(\s*['"`](?:xpath=|\/\/|[^'"`\n]*:nth-(?:child|of-type))/g,
    raw: true,
    say: 'find elements by role, label or test id, not by position',
  },
  {
    id: 'check-in-if',
    re: /(?:&&|\|\||\?)\s*(?:await\s+)?expect\s*[.(]/g,
    say: 'a check behind a condition may never run. Make the test set up the state it needs, then always check',
  },
  {
    id: 'trivial-check',
    re: /\bexpect(?:\.soft)?\s*\(\s*(?:true|false|null|undefined|\d+|(['"`])[^'"`\n]*\1)\s*\)/g,
    say: 'this checks a fixed value, so it can never fail. Check what the product returned or shows',
  },
  { id: 'retries', re: /\bretries\s*:/g, say: 'a retry hides a flaky test. Fix the cause: the run uses no retries' },
  {
    id: 'force',
    warn: true,
    re: /\bforce\s*:\s*true\b/g,
    say: 'force skips the checks a real user is subject to. Find out what covers the element',
  },
  {
    id: 'instant-check',
    warn: true,
    re: /expect\s*\(\s*await\s+[^\n]*\.(?:isVisible|isHidden|isEnabled|isChecked|textContent|innerText|inputValue|count)\s*\([^)]*\)\s*\)/g,
    say: 'this looks once and does not wait. Use await expect(locator).toBeVisible(), toHaveText() and so on',
  },
];

/** The rules in RULES: each is a pattern. */
function patterns({ code, bare }, now, add) {
  for (const r of RULES) {
    if (now && !r.now) continue;
    for (const m of (r.raw || /['"`]/.test(r.re.source) ? code : bare).matchAll(r.re)) {
      // Not a statement of its own: awaited on the line above, returned, or one of the promises in a list.
      if (r.id === 'missing-await' && /(?:\bawait|\breturn|=>|[[,(=])$/.test(bare.slice(0, m.index).trimEnd()))
        continue;
      add(m.index + m[0].search(/\S/), r.id, r.say, r.warn);
    }
  }
}

/** A test with no check in it. */
function emptyTests(bare, add) {
  for (const m of bare.matchAll(/(?<![\w.])test(?:\.fail)?\s*\(\s*['"`]/g)) {
    const body = block(bare, bare.indexOf('(', m.index));
    if (!/\b(?:expect|assert|verify|check)\w*\s*[.(]|\.(?:expect|assert|verify)\w*\s*\(/.test(body))
      add(m.index, 'no-check', 'this test checks nothing, so it cannot fail');
  }
}

/** A check in the body of an "if". */
function checksInIf(bare, add) {
  for (const m of bare.matchAll(/\bif\s*\(/g)) {
    const cond = block(bare, bare.indexOf('(', m.index));
    const from = m.index + m[0].length - 1 + cond.length;
    const brace = bare.slice(from).match(/^\s*\{/);
    const body = brace ? block(bare, from + brace[0].length - 1) : bare.slice(from).split('\n')[0];
    if (/\bexpect\s*[.(]/.test(body))
      add(
        m.index,
        'check-in-if',
        'a check inside "if" may never run. Make the test set up the state it needs, then always check',
      );
  }
}

/** A check in a "try" whose "catch" would swallow its failure. */
function checksInTry(bare, add) {
  for (const m of bare.matchAll(/\btry\s*\{/g)) {
    const body = block(bare, m.index + m[0].length - 1);
    if (/\bexpect\s*[.(]/.test(body) && /^\s*catch\b/.test(bare.slice(m.index + m[0].length - 1 + body.length)))
      add(m.index, 'swallowed-check', 'a check inside try/catch cannot fail the test. Let it throw');
  }
}

/** [{ line, rule, level, message }] for one file. `now` limits it to the write-time rules. `blocked` is app.blockedHosts. */
function lint(src, { now = false, spec = true, blocked = [] } = {}) {
  const masked = mask(src);
  const found = [];
  const lineAt = (i) => src.slice(0, i).split('\n').length;
  const add = (i, rule, message, warn) =>
    found.push({ line: lineAt(i), rule, level: warn ? 'warning' : 'error', message });

  patterns(masked, now, add);
  for (const h of blocked) {
    const at = h ? src.toLowerCase().indexOf(String(h).toLowerCase()) : -1;
    if (at !== -1) add(at, 'blocked-host', `${h} is listed in app.blockedHosts, so no test may name it`);
  }
  if (!now && spec) {
    emptyTests(masked.bare, add);
    checksInIf(masked.bare, add);
  }
  if (!now) checksInTry(masked.bare, add);

  const seen = new Set();
  return found
    .filter((f) => !seen.has(`${f.line}${f.rule}`) && seen.add(`${f.line}${f.rule}`))
    .sort((a, b) => a.line - b.line);
}

module.exports = { lint };
