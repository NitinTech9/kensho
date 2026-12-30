---
name: cases
description: Write the manual test cases for an analysed ticket and take them through the user's review and approval. Use when the user asks for test cases for a ticket, or wants to review, change or approve them.
argument-hint: <ticket> [redo]
---

# Write and review test cases

Arguments: `$ARGUMENTS`. The first is the ticket id.

1. Run `kensho status <ID>`. If the analysis is not done, tell the user to run `/kensho:analyze <ID>` and stop. With `redo`, run `kensho redo <ID> cases`.
2. If the cases step is not done, start the `kensho:case-writer` agent with the ticket id.
3. Run `kensho review <ID>` and **put its whole output in your reply**: questions, findings, every row, what each case starts from and expects, and the public endpoints. Never shorten it or replace it with a summary. The user cannot approve what they cannot see, and command output is folded away.
4. Ask for a decision, with the approval line exactly as the review printed it:
   > To approve, send `approve <ID> <code>` as a message on its own. Or tell me what to change: remove 3, change 7 to "...", add a case for ...
5. **Changes:** make small edits to `cases.json` yourself, and start the `case-writer` agent again for larger ones. Never renumber cases. Run `kensho check <ID> cases`, then go back to step 3 and show the full list again.
6. **Approval:** only the user's own `approve <ID> <code>` message approves, and Kensho records it when they send it. You will be told whether it was recorded. No command does it, so never try one. If the user says "yes" or "approve" without the code, give them the line to send again. If the code is refused, the list changed after it was shown: go back to step 3.

Any later change to the cases cancels the approval.

After approval, suggest `/kensho:automate <ID> api` or `ui`, and `/kensho:post <ID>` to add the cases to Jira.
