# Kensho

Kensho means "verification". It is a set of Claude Code plugins that take a ticket to reviewed test cases, and then to automated tests in your own framework. A person approves the test cases before anything is automated or posted.

```
ticket → analysis → test cases → your approval → automated tests
                                               ↘ Jira (optional)
```

## What you need

- Claude Code
- Node 18 or later. Playwright needs 20 or later
- A stack pack for your test tool

| Pack | UI tests | API tests | State |
|---|---|---|---|
| `kensho-playwright` | yes | yes | ready to try |
| `kensho-restassured` | no | yes | planned |
| `kensho-selenium` | yes | no | planned |
| `kensho-cypress` | yes | yes | planned |

UI and API can use different packs. Without a pack you can still analyse tickets and write test cases.

## Install

In Claude Code, inside your test project:

```
/plugin marketplace add NitinTech9/kensho
/plugin install kensho@kensho
/plugin install kensho-playwright@kensho
```

Then run `/kensho:setup`. It looks at your project, asks a few questions and creates a `.kensho` folder.

## Use

| Command | What happens |
|---|---|
| `/kensho:analyze ABC-123` | Reads the ticket and the product code. Add `pr:42` to limit it to a pull request |
| `/kensho:cases ABC-123` | Writes the test cases and shows you all of them to change or approve. You approve by sending the line it ends with, such as `approve ABC-123 3f9a1c2e` |
| `/kensho:automate ABC-123 api` | Writes the API tests and runs them. Use `ui` for UI tests |
| `/kensho:post ABC-123` | Optional: adds the approved cases to Jira without duplicates |
| `/kensho:fix-test <file or error>` | Finds out why a test fails |
| `/kensho:status` | Shows every ticket and its next step |

Jira is optional. Without a Jira connection, paste the ticket when asked.

To try it without your own product, use the [demo app](examples/demo-app/README.md).

## What happens at each step

This is what each command does, shortened. The lines after `>` are the ones you type. The counts, the approval code and the Jira keys are examples.

A guard hook checks every tool call shown here. It is what stops a write to product code, a read of a secrets file, a run against a blocked address, or an edit to a signed record.

### Setup, once per project

```
> /kensho:setup

● looks at package.json and the test folders to find your test tool
● asks once for what it could not find: project name, pack for API and for UI,
  the app's address, Jira site and project, where the product code is

● Bash(kensho init --name "Order desk" --api kensho-playwright --ui kensho-playwright)
  └ created .kensho/config.json
  └ created .kensho/knowledge/...
● Edit(.kensho/config.json)                         app address, test folders, blocked hosts
● Write(.kensho/config.local.json)                  product code folders on this computer

● Bash(kensho-playwright init)
  └ created playwright.config.ts, .env.example, tests/auth.setup.ts, tests/support/fixtures.ts
  └ next: npm install -D @playwright/test && npx playwright install chromium
  └ next: copy the example environment file to .env and fill in a test user yourself

● Bash(kensho doctor)
  └ Everything is ready.

● Set up. Next: /kensho:analyze <ticket>
```

### Analysis

```
> /kensho:analyze ABC-123

● Bash(kensho status ABC-123)
● reads the ticket from Jira, or asks you to paste it
● Write(.kensho/tickets/ABC-123/ticket.json)
● Bash(kensho step ABC-123 fetch done)

● Agent(kensho:analyst)
  └ reads the ticket and the product code (read only), and may open the app
  └ Write(.kensho/tickets/ABC-123/analysis.md)      scope, risks, user flows F1, F2, ...
  └ Bash(kensho step ABC-123 analyze done)          checks sections, risks, flow ids

● Analysis done, with what it found. Next: /kensho:cases ABC-123
```

### Test cases and your approval

```
> /kensho:cases ABC-123

● Agent(kensho:case-writer)
  └ works from the analysis only, not the product code
  └ Write(.kensho/tickets/ABC-123/cases.json)       12 cases, 3 findings
  └ Bash(kensho check ABC-123 cases)                every flow has a case or a finding
  └ Bash(kensho step ABC-123 cases done)

● Bash(kensho review ABC-123)
  └ prints every case, finding, question and public endpoint, then:
    To approve, send:  approve ABC-123 3f9a1c2e

● Here is the full list. Ask for changes, or send the approval line yourself.


> approve ABC-123 3f9a1c2e

● Approval hook
  └ the code matches the list on disk, so a signed approval is recorded
```

There is no approve command. Only this message, typed by you, approves. If the list changes afterwards, the code changes and the approval is cancelled.

### API tests

```
> /kensho:automate ABC-123 api

● Bash(kensho status ABC-123)                       the approval is current
● Bash(kensho doctor)                               the pack and the app are ready
● Bash(kensho step ABC-123 api running)

● Agent(kensho:automator)
  └ Bash(kensho-playwright guide api)
  └ Write(tests/api/orders.spec.ts)                 one test per case: "ABC-123:TC-6 ..."
     └ lint hook: checks the file as it is written
  └ Bash(kensho-playwright run --ticket ABC-123 --layer api tests/api/orders.spec.ts)
     └ lint, then Playwright with no retries, then a signed run-api.json
     └ 7 passed, 0 failed, 0 failed as expected (known bugs), 0 skipped

● Bash(kensho status ABC-123)                       the report is checked against the record

● Agent(kensho:test-reviewer)
  └ reads each test against its case
  └ Write(.kensho/tickets/ABC-123/verdicts-api.json)
  └ Bash(kensho verdict ABC-123 api)                a signed review-api.json: 7 of 7 prove their case

● Bash(kensho step ABC-123 api done)
  └ checks again: the run is signed, green, after the approval, its files are
    unchanged, every case has a passing test, and every test proves its case

● API tests done. Next: /kensho:automate ABC-123 ui
```

### UI tests

```
> /kensho:automate ABC-123 ui

● Bash(kensho status ABC-123)
● Bash(kensho doctor)
● Bash(kensho step ABC-123 ui running)

● Agent(kensho:automator)
  └ Bash(kensho-playwright guide ui)
  └ Write(tests/pages/OrdersPage.ts)                one page object per screen
  └ Write(tests/ui/orders.spec.ts)                  one test per case: "ABC-123:TC-1 ..."
  └ Bash(kensho-playwright run --ticket ABC-123 --layer ui tests/ui/orders.spec.ts)
     └ lint, then Playwright in a browser, then a signed run-ui.json
     └ 5 passed, 0 failed, 0 failed as expected (known bugs), 0 skipped
     └ warning, only if a file the API tests use was changed:
       tests/support/fixtures.ts changed after the last api run of ABC-123,
       so that run no longer counts

● Agent(kensho:test-reviewer)
  └ Write(.kensho/tickets/ABC-123/verdicts-ui.json)
  └ Bash(kensho verdict ABC-123 ui)                 a signed review-ui.json: 5 of 5 prove their case

● Bash(kensho step ABC-123 ui done)

● UI tests done. Next: optional: /kensho:post ABC-123
```

Two paths are the same for API and UI and are not shown:

- **A test is weak or wrong.** The automator is started again with the reviewer's findings, then the reviewer again, for at most two rounds.
- **The run is red.** The reviewer still reads the tests and says whether the product or the test is at fault. The step is not marked done, and you get a bug report when the product is at fault.

### Jira, optional

```
> /kensho:post ABC-123

● Bash(kensho status ABC-123)                       stops without a current approval
● Bash(kensho step ABC-123 jira running)
● Bash(kensho jira show ABC-123)                    settles what an earlier try left behind
● Jira: search for test issues already linked to the ticket
● Bash(kensho jira linked ABC-123 QA-90)            records the ones that exist
● Bash(kensho jira claim ABC-123 1 2 3)             claims the cases before creating issues
● Jira: create issue × 3
● Bash(kensho jira add ABC-123 1=QA-101 2=QA-102 3=QA-103)
● Bash(kensho step ABC-123 jira done)
```

### At any time

```
> /kensho:status

● Bash(kensho status)
  └ ABC-123: fetch done, analyze done, cases done, api done, ui running.
    Next: /kensho:automate ABC-123 ui


> /kensho:fix-test tests/ui/orders.spec.ts

● looks for the error in .kensho/knowledge/failures.md and known-bugs.md
● Bash(kensho-playwright guide fix)
● runs the test and reads the full error, then says which it is:
  └ the test is wrong: fixes the cause, with no fixed wait, looser check or skip
  └ the product is wrong: leaves the check alone and gives you a bug report
  └ the environment is wrong: says what to fix
● runs it again, at least 5 times for a flaky test
```

## What it will not do

- **Approve its own work.** An approval is recorded only when you send `approve <ticket> <code>` as a message of your own. No command does it, so nothing Claude or an agent runs can. The code belongs to the exact list you were shown, with every field of every case, and any later change cancels the approval.
- **Hide a bug.** When the product breaks an approved rule, the test stays red and you get a bug report. A test may be marked as an expected failure only for a case you approved as a known bug.
- **Claim a run that did not happen.** A step is done only when the last run proved every approved case: a test that names the case as `<ticket>:TC-<id>` in its title ran and passed, against the address in the config, with no retries, after the approval, and no file it depends on has changed since. A skipped test or a comment proves nothing. When work on one layer changes a file the other layer's tests use, `kensho status` says that the other run is out of date.
- **Take a passing test at its word.** After every run, green or red, a separate reviewer agent reads each test against its case. The step is done only when every test would fail if the product broke the rule, and on a red run the reviewer also says whether the product or the test is at fault. The agent that wrote the tests cannot record that review.
- **Post to Jira twice,** or without an approval. Two sessions posting the same ticket cannot take each other's claims.
- **Leave a flow untested without saying so.** Every user flow the analysis finds needs a case, or a finding that says why not.
- **Change product code,** read files that hold secrets, or run against an address in `app.blockedHosts`.

These limits are hooks and checks in code, not only instructions. The approval and the run records are signed with a key in `~/.config/kensho/key`, which Kensho creates on first use, so a record written by hand is not accepted. Because that key stays on your computer, an approval counts only there.

Two kinds of limit, and they are not equally strong. The approval and the proof of a run hold however a command is phrased. The guard on shell commands (product code, secrets, blocked hosts) reads commands the way a careful person would and catches the ordinary ways to get it wrong, but a shell can always be made to do something it cannot see. Give Claude read-only access to product code where that matters. None of this is a security boundary against a person on the same computer.

## The `.kensho` folder

| Path | Commit it? | Contents |
|---|---|---|
| `config.json` | yes | Stack, folders, Jira settings |
| `config.local.json` | no | Folders on your own computer, such as the product code |
| `knowledge/` | yes | What the team has learned about the product |
| `tickets/` | no | Analysis, cases and run records for each ticket |

## Work on Kensho

```
npm test            # no installs needed
npm ci && npm run lint   # ESLint and Prettier
npm run format      # fix formatting
npm run validate    # check the plugin files
claude --plugin-dir ./plugins/kensho --plugin-dir ./plugins/kensho-playwright
```

To add a test tool, read [what a stack pack must provide](plugins/kensho/guides/packs.md) and copy `plugins/kensho-playwright`. A pack is one plugin with five commands and a signed run record. The core does not change.

Raise `version` in a plugin's `plugin.json` with every release. Teammates get an update only when that number changes.

## Licence

[MIT](LICENSE)
