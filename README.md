# Kensho (検証)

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
| `/kensho:cases ABC-123` | Writes the test cases and shows you all of them to change or approve |
| `/kensho:automate ABC-123 api` | Writes the API tests and runs them. Use `ui` for UI tests |
| `/kensho:post ABC-123` | Optional: adds the approved cases to Jira without duplicates |
| `/kensho:fix-test <file or error>` | Finds out why a test fails |
| `/kensho:status` | Shows every ticket and its next step |

Jira is optional. Without a Jira connection, paste the ticket when asked.

To try it without your own product, use the [demo app](examples/demo-app/README.md).

## What it will not do

- **Approve its own work.** Only you can approve, and changing a case cancels the approval.
- **Hide a bug.** When the product breaks an approved rule, the test stays red and you get a bug report.
- **Claim a run that did not happen.** A step is done only when there is a green run of the current files covering every case.
- **Change product code,** read files that hold secrets, or run against an address in `app.blockedHosts`.

These limits are hooks and checks in code, not only instructions. They catch mistakes. They are not a security boundary against someone trying to get around them.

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
npm run validate    # check the plugin files
claude --plugin-dir ./plugins/kensho --plugin-dir ./plugins/kensho-playwright
```

To add a test tool, read [what a stack pack must provide](plugins/kensho/guides/packs.md) and copy `plugins/kensho-playwright`. A pack is one plugin with five commands. The core does not change.

Raise `version` in a plugin's `plugin.json` with every release. Teammates get an update only when that number changes.
