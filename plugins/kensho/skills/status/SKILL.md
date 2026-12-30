---
name: status
description: Show where each Kensho ticket stands and what to do next, or explain how Kensho works. Use when the user asks what is in progress, what to do next, or how to use Kensho.
argument-hint: [ticket]
---

# Where things stand

Run `kensho status $ARGUMENTS`. If the project is not set up, suggest `/kensho:setup`.

Show the result as a short table: ticket, progress, next step. A step shown as "done but no longer holds" was proved once and something changed since: say what, from `kensho status <ticket>`. If the user seems new to Kensho, add the order of the commands:

1. `/kensho:setup`: once per project
2. `/kensho:analyze <ticket>`: read the ticket and the code
3. `/kensho:cases <ticket>`: write the test cases, and you approve them
4. `/kensho:automate <ticket> api` or `ui`: write and run the tests
5. `/kensho:post <ticket>`: optional, add the cases to Jira

`/kensho:fix-test` helps with a failing test at any time.
