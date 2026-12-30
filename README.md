# Kensho

Kensho means "verification". It is a set of Claude Code plugins that take a ticket to reviewed test cases, and then to automated tests in your own framework. A person approves the test cases before anything is automated or posted.

```
ticket → analysis → test cases → your approval → automated tests
                                               ↘ Jira (optional)
```

![A ticket going through Kensho: the analysis finds a rule the product breaks, the user approves the test cases by sending a message, the API test for that rule fails, the reviewer confirms the tests are right, and the step stays blocked with a bug report](assets/demo/kensho-demo.gif)

The animation replays the run of the [demo app](examples/demo-app/README.md), shortened. [How it is made](assets/demo/README.md).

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

This is what each command does, shortened. The lines after `>` are the ones you type. The text of each picture is in [assets/demo/steps](assets/demo/steps). The counts, the approval code and the Jira keys are examples.

A guard hook checks every tool call shown here. It is what stops a write to product code, a read of a secrets file, a run against a blocked address, or an edit to a signed record.

### Setup, once per project

![/kensho:setup: finds the test tool, asks a few questions, runs kensho init, the pack init and kensho doctor](assets/demo/steps/setup.png)

### Analysis

![/kensho:analyze: saves the ticket, then the analyst agent writes analysis.md and the step is checked](assets/demo/steps/analyze.png)

### Test cases and your approval

![/kensho:cases: the case writer writes cases.json, kensho review prints the list, and the user sends the approve line](assets/demo/steps/cases.png)

There is no approve command. Only this message, typed by you, approves. If the list changes afterwards, the code changes and the approval is cancelled.

### API tests

![/kensho:automate api: the automator writes and runs the tests, the test reviewer records verdicts, and the step is checked again](assets/demo/steps/automate-api.png)

### UI tests

![/kensho:automate ui: the same steps for the UI tests, with page objects and a warning when a shared file changed](assets/demo/steps/automate-ui.png)

Two paths are the same for API and UI and are not shown:

- **A test is weak or wrong.** The automator is started again with the reviewer's findings, then the reviewer again, for at most two rounds.
- **The run is red.** The reviewer still reads the tests and says whether the product or the test is at fault. The step is not marked done, and you get a bug report when the product is at fault.

### Jira, optional

![/kensho:post: finds issues already in Jira, claims the cases, creates the issues and records them](assets/demo/steps/post.png)

### At any time

![/kensho:status shows each ticket and its next step, and /kensho:fix-test finds out why a test fails](assets/demo/steps/any-time.png)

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
