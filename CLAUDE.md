# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Kensho is a Claude Code plugin marketplace: a core plugin (`plugins/kensho`) that takes a ticket through analysis, test cases, human approval and automation, plus one "stack pack" plugin per test tool (`plugins/kensho-playwright` is the only one so far).

## Commands

```
npm test                                                             # all tests, nothing to install
node --test test/core.test.js                                        # one file
node --test --test-name-pattern="blocked hosts" test/core.test.js    # one test
npm ci && npm run lint                                               # ESLint and Prettier (the only thing that needs an install)
npm run format                                                       # fix what can be fixed automatically
npm run validate                                                     # check plugin manifests (needs the claude CLI)
claude --plugin-dir ./plugins/kensho --plugin-dir ./plugins/kensho-playwright   # try the plugins locally
node examples/demo-app/server.js                                     # demo product on http://localhost:3100
```

There is no build step. CI runs `npm test` on Node 18 and 22, and `npm run lint` once. ESLint (`eslint.config.js`) and Prettier are development tools at the repository root and are never loaded by a plugin. Lint limits a function to a complexity of 20: when one grows past that, split it by what it checks, as `guard.js` and `cases.js` do, instead of turning the rule off. The plugins are plain CommonJS with no npm dependencies, so keep to Node built-ins that exist in Node 18.

## Architecture

**Prompts drive, code enforces.** `skills/` (the `/kensho:*` commands) and `agents/` are Markdown prompts that call the `kensho` CLI (`bin/kensho` → `lib/cli.js`). The rules that matter are enforced in `lib/`, not only stated in the prompts. When changing a rule, change both.

**State lives in the user's project**, under `.kensho/`, never in this repo. `lib/project.js` finds it by walking up from `CLAUDE_PROJECT_DIR` or the cwd. Each ticket has a folder `.kensho/tickets/<ID>/`:

| File | Written by | Checked by |
|---|---|---|
| `ticket.json`, `analysis.md`, `cases.json` | Claude | `kensho check` (`cli.js`, `analysis.js`, `cases.js`) |
| `state.json` (steps and signed approval) | `kensho step`, `redo`, and the approval hook `approve.js` | `state.js` |
| `jira.json` (case → issue ledger) | `kensho jira ...` | `ledger.js` |
| `run-<layer>.json` (signed) | the pack's `run` command | `runProblem` in `cli.js` |
| `verdicts-<layer>.json`, then `review-<layer>.json` (signed) | the `test-reviewer` agent, then `kensho verdict` | `reviewProblem` in `cli.js` |

The guard hook blocks the Edit and Write tools on the last three, and for subagents also shell commands that are not plainly read-only. That is a nudge. What makes a hand-written approval or run record useless is the signature (`lib/sign.js`, key in `~/.config/kensho/key`).

**Gates that span several files:**

- **There is no approve command.** `lib/approve.js` (UserPromptSubmit) records an approval when the user's whole message is `approve <ID> <code>`, where the code is the one `kensho review` printed for the list as it is on disk. Keep it that way: anything the model can run, it can run by mistake.
- Approval stores a signed hash of `cases`, `findings`, `questions` and `publicEndpoints` (`state.js`), and `cases.render` must show every one of those fields. Any change to them cancels it, and `select`, `jira claim`, `jira add` and finishing a `jira`, `api` or `ui` step all require it to be current.
- `kensho step <ID> <step> done` re-verifies the output (`whyNotDone` in `cli.js`), and `kensho status` re-verifies steps already marked done. `status`, `step` and the pack's `run` also warn when a file used by a layer's last run has changed (`outdatedRuns`), whatever that step's status, because writing the UI tests often changes fixtures the API tests share. For `api` and `ui` that means a signed run record for this ticket, layer and configured address, written after the approval, green, with file hashes that still match, and for every case a test titled `<ID>:TC-<id>` that passed (or failed as expected, only when the case has `knownBug`): `cases.unproven`. After that it needs a review record for the same file hashes in which every test `proves` its case (`reviewProblem`). The guard lets only the `kensho:test-reviewer` agent run `kensho verdict`, and lets that agent write nothing but its verdicts file.
- Jira issues are claimed before creation and recorded after, so a lost reply is looked up instead of creating a duplicate. `add` takes only a claimed case or an issue recorded by `linked`. A claim is released by the token it printed, or by anyone once it is 15 minutes old.

**Hooks:**

- `lib/guard.js` (PreToolUse) blocks secrets, product code writes, blocked hosts, edits to records, and anything that reaches for the signing key or the approval code. It reads shell commands through `lib/shell.js` (words with quotes removed, simple variables filled in, `cd` followed), and where it matters it allows a known list of read-only commands instead of trying to list every command that writes. It must do nothing in projects without `.kensho/config.json`, a config that cannot be parsed must turn off only what depends on it, and an unexpected error must allow the call, so that a bug never locks the user out. When you add a rule, add both a command it must block and a similar one it must allow to `test/core.test.js`.
- `lib/approve.js` (UserPromptSubmit) is the approval, as above.
- `lib/brief.js` (SessionStart) adds a short status to the session.
- The Playwright pack's `lib/after-write.js` (PostToolUse) runs only the lint rules marked `now: true`. Lint is advice to the agent: it can always be written around, so nothing may depend on it. What must hold is checked from the run record.

**Core and packs share a contract, not code.** The core runs `kensho-<tool>` as a command (`doctor`, `init`, `guide`, `lint`, `run`) and reads the run record it writes. The contract is `plugins/kensho/guides/packs.md`. Plugins are installed separately, so a pack cannot `require` from the core: `kensho-playwright/lib/project.js` deliberately repeats a few helpers, and the 16-character SHA-256 file hash, the record signature and the target address must be computed the same way on both sides (`test/playwright.test.js` checks a pack-written record with the core's `sign.valid`). Adding a tool means adding a pack (copy `kensho-playwright`) and listing it in `.claude-plugin/marketplace.json`; the core should not need to change.

## Things to keep in step

- Every row of "User flows" in the analysis has an id (F1, F2), and `cases.check` requires each to be named in the `flows` of a case or a finding.
- `guides/*.md` are printed to agents by `kensho guide` and `kensho-playwright guide`, and the tests check some against the code: the analysis guide must name every section and risk in `analysis.js`, the example in the cases guide must pass `cases.check`, and the `ts` examples in the Playwright `api` and `ui` guides must pass `lint.js`.
- Tests run the CLI and the hooks as child processes against a temporary project with its own home folder (the `project()` helper in `test/core.test.js`; `p.approve()` sends the approval message as the user would). The pack's `run` is tested against a stand-in for Playwright. Each error-level Playwright lint rule has a failing sample in `BAD` in `test/playwright.test.js`.
- The demo app breaks one of its ticket's rules on purpose, so a correct end-to-end run finishes with a red test. Do not "fix" it.
- Raise `version` in a plugin's `plugin.json` with every release. Users get an update only when that number changes.
