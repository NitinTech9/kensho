# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Kensho is a Claude Code plugin marketplace: a core plugin (`plugins/kensho`) that takes a ticket through analysis, test cases, human approval and automation, plus one "stack pack" plugin per test tool (`plugins/kensho-playwright` is the only one so far).

## Commands

```
npm test                                                             # all tests, nothing to install
node --test test/core.test.js                                        # one file
node --test --test-name-pattern="blocked hosts" test/core.test.js    # one test
npm run validate                                                     # check plugin manifests (needs the claude CLI)
claude --plugin-dir ./plugins/kensho --plugin-dir ./plugins/kensho-playwright   # try the plugins locally
node examples/demo-app/server.js                                     # demo product on http://localhost:3100
```

There is no build or lint step. CI runs `npm test` on Node 18 and 22. The plugins are plain CommonJS with no npm dependencies, so keep to Node built-ins that exist in Node 18.

## Architecture

**Prompts drive, code enforces.** `skills/` (the `/kensho:*` commands) and `agents/` are Markdown prompts that call the `kensho` CLI (`bin/kensho` → `lib/cli.js`). The rules that matter are enforced in `lib/`, not only stated in the prompts. When changing a rule, change both.

**State lives in the user's project**, under `.kensho/`, never in this repo. `lib/project.js` finds it by walking up from `CLAUDE_PROJECT_DIR` or the cwd. Each ticket has a folder `.kensho/tickets/<ID>/`:

| File | Written by | Checked by |
|---|---|---|
| `ticket.json`, `analysis.md`, `cases.json` | Claude | `kensho check` (`cli.js`, `analysis.js`, `cases.js`) |
| `state.json` (steps and approval) | `kensho step`, `approve`, `redo` | `state.js` |
| `jira.json` (case → issue ledger) | `kensho jira ...` | `ledger.js` |
| `run-<layer>.json` | the pack's `run` command | `runProblem` in `cli.js` |

The guard hook blocks the Edit and Write tools on the last three, and for subagents also shell commands that write them.

**Gates that span several files:**

- Approval stores a hash of `cases`, `findings` and `questions` (`state.js`). Any change to them cancels it, and `select`, `jira claim` and finishing an `api` or `ui` step all require it to be current.
- `kensho step <ID> <step> done` re-verifies the output (`whyNotDone` in `cli.js`). For `api` and `ui` that means a green run record, file hashes that still match, and every case cited as `TC-<id>` in the test files.
- Jira issues are claimed before creation and recorded after, so a lost reply is looked up instead of creating a duplicate.

**Hooks:**

- `lib/guard.js` (PreToolUse) blocks secrets, product code writes, blocked hosts and edits to records. It makes `kensho approve` ask the user, and refuses it outright for subagents. It must do nothing in projects without `.kensho/config.json`, and an unexpected error must allow the call, so that a bug never locks the user out.
- `lib/brief.js` (SessionStart) adds a short status to the session.
- The Playwright pack's `lib/after-write.js` (PostToolUse) runs only the lint rules marked `now: true`.

**Core and packs share a contract, not code.** The core runs `kensho-<tool>` as a command (`doctor`, `init`, `guide`, `lint`, `run`) and reads the run record it writes. The contract is `plugins/kensho/guides/packs.md`. Plugins are installed separately, so a pack cannot `require` from the core: `kensho-playwright/lib/project.js` deliberately repeats a few helpers, and the 16-character SHA-256 file hash must be computed the same way on both sides. Adding a tool means adding a pack (copy `kensho-playwright`) and listing it in `.claude-plugin/marketplace.json`; the core should not need to change.

## Things to keep in step

- `guides/*.md` are printed to agents by `kensho guide` and `kensho-playwright guide`, and the tests check some against the code: the analysis guide must name every section and risk in `analysis.js`, the example in the cases guide must pass `cases.check` (apart from the missing 401/403 case), and the `ts` examples in the Playwright `api` and `ui` guides must pass `lint.js`.
- Tests run the CLI and guard as child processes against a temporary project (the `project()` helper in `test/core.test.js`). Each error-level Playwright lint rule has a failing sample in `BAD` in `test/playwright.test.js`.
- The demo app breaks one of its ticket's rules on purpose, so a correct end-to-end run finishes with a red test. Do not "fix" it.
- Raise `version` in a plugin's `plugin.json` with every release. Users get an update only when that number changes.
