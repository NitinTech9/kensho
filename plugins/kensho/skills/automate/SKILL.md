---
name: automate
description: Turn the approved test cases of a ticket into automated API or UI tests and run them. Use when the user asks to automate a ticket's test cases.
argument-hint: <ticket> [api|ui]
---

# Automate the approved cases

Arguments: `$ARGUMENTS`: the ticket id, then `api` or `ui`. Without a layer, do each one that has cases, one after the other and never at the same time.

1. Run `kensho status <ID>`. If the cases are not approved, tell the user to run `/kensho:cases <ID>` and stop.
2. Run `kensho doctor`. If the stack pack or the app is not ready, say what to fix and stop.
3. Run `kensho step <ID> <layer> running`, then start the `kensho:automator` agent with the ticket id and the layer.
4. **Check its report against the record.** Run `kensho status <ID>` and read `.kensho/tickets/<ID>/run-<layer>.json`. If they disagree, the record is right. If the status warns that the other layer's run is out of date, this work changed a file that layer uses: tell the user which file, and that the other layer must be automated again after this one.
5. **Have the tests reviewed**, whether the run is green or red, as long as tests ran. Start the `kensho:test-reviewer` agent with the ticket id and the layer. It gives each test a verdict against its case, and for a failed test says whether the product or the test is at fault. Never write or record verdicts yourself.
   - Green run and every test proves its case: run `kensho step <ID> <layer> done`.
   - Red run and every test proves its case: the failures are product bugs. Leave the step blocked and report them.
   - Some are weak or wrong: start the `kensho:automator` agent again with the reviewer's findings, word for word, then the reviewer again. After two rounds, stop and run `kensho step <ID> <layer> blocked --note "<the findings left>"`.
6. Tell the user:
   - the test files, and the passed, failed and skipped counts
   - each suspected product bug, as steps, expected and actual. The test for it stays red until they decide. If they confirm the bug, add it to `.kensho/knowledge/known-bugs.md`, set `knownBug` on the case, and take the list through `/kensho:cases <ID>` so the user approves it again. Only then may the test be marked as an expected failure
   - any case without a test, and why
   - what the reviewer found, and what was fixed because of it
7. If the run taught us something about the product, offer to add it to `.kensho/knowledge/product/<module>.md`.

Do not commit anything unless the user asks.
