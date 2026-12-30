# How to write test cases

You turn the analysis into `.kensho/tickets/<ID>/cases.json`. A person reviews this list, and the approved cases become tests.

## Think like a tester

A developer's test proves the code. A tester's case proves the product: who does what, on which record, and what they see.

- **One line per case:** "Verify that a store manager can cancel order 1042 before it ships, and it shows as Cancelled in the list." Aim for 35 words or fewer: the check warns above that.
- **Real data.** Use the records and values the ticket names. Never swap them for made-up ones.
- **Every case must be able to fail.** If this change cannot affect a case, leave it out.
- **Match the size of the change.** A one-line fix needs a handful of cases. A feature needs up to about 30.
- **One case per outcome.** Same steps and same result is one case with the variants named in it. A different cause or a different message is its own case.

## Cover, where the change reaches

1. The ticket's own example, now working. Then its opposite: the same steps where it must still be refused.
2. Every flow in "User flows", including each regression flow.
3. Every message on each screen it appears on, and the screens where it must never appear.
4. Limits and mistakes: each value from "Inputs, states and roles" that has its own outcome.
5. Forbidden moves next to each allowed one, and each role both ways.
6. Save, reopen, and the value is still there. Cancel, and nothing changed.
7. A record from before the change, taken through a full flow.
8. What must stay the same: the default option beside a new one, and fields the edit must not touch.

**API cases** pin what a user cannot see: exact status, error field, saved data. Every endpoint needs one case for a request that is not signed in, unless it is public (then list it in `publicEndpoints`, which the reviewer sees and approves like a case). Every endpoint that changes data needs one case with `expected.persisted`.

**Manual cases** are only for what no test can check: another company's system, paper, production-size data, a release step. "Hard to automate" is not a reason.

## Findings and questions

- A **finding** needs a decision or an owner: a risk that fired, a screen that was missed, old records that never get the fix. Every risk that fired and every missed place becomes a finding or a case.
- A **question** is a requirement with two reasonable readings. Never pick one silently: a passing test for the wrong behaviour is the worst thing this process can produce. The list cannot be approved while a question is open.

## The file

```json
{
  "ticket": "ABC-123",
  "summary": "Cancel an order before it ships",
  "publicEndpoints": [],
  "findings": [
    { "title": "The monthly report still counts cancelled orders.", "detail": "report.js:88 was not changed.", "needs": "a product decision before release" }
  ],
  "questions": [
    { "question": "Can a clerk cancel, or only a manager?", "options": ["Managers only", "Both"], "cases": [1] }
  ],
  "cases": [
    {
      "id": 1,
      "section": "Cancelling an order",
      "layer": "ui",
      "flows": ["F1"],
      "text": "Verify that a manager can cancel order 1042 before it ships, and it shows as Cancelled in the list.",
      "given": "a manager, and a paid order that has not shipped",
      "expected": { "message": "Order cancelled" },
      "evidence": [{ "kind": "ticket", "ref": "acceptance criterion 1" }]
    },
    {
      "id": 2,
      "section": "API: cancel",
      "layer": "api",
      "text": "Verify that cancelling an unshipped order returns 200 and the order is saved as cancelled.",
      "endpoint": "POST /orders/{id}/cancel",
      "given": "a paid order created by the test",
      "expected": { "status": 200, "persisted": "GET /orders/{id} returns status cancelled" },
      "evidence": [{ "kind": "source", "ref": "src/orders.js:57" }]
    },
    {
      "id": 3,
      "section": "API: cancel",
      "layer": "api",
      "text": "Verify that cancelling without being signed in returns 401 and the order does not change.",
      "endpoint": "POST /orders/{id}/cancel",
      "given": "a paid order, and a request with no session",
      "expected": { "status": 401 },
      "evidence": [{ "kind": "source", "ref": "src/auth.js:12" }]
    }
  ]
}
```

- `layer` is `ui`, `api` or `manual`. A check that needs both goes to `ui`.
- `evidence.kind` is `ticket`, `comment`, `pr`, `source`, `probe`, `existing-test` or `user-decision`. No evidence means it is a question, not a case. A `source` ref is `file:line` with the path from the top of the product code, as the analysis cites it. The check looks the file and line up.
- `knownBug`: never set it on your own. When the analysis shows the product is wrong today, write the case for the correct behaviour, add a finding, and let its test fail: that red test is the result. `knownBug` is added later, with a one-line reason and evidence of kind `user-decision`, once the user has confirmed the bug and chosen to keep the test as an expected failure. The check refuses it without that evidence. Only a case with `knownBug` may have a test that is expected to fail, and the reviewer sees the reason.
- `extends`: the existing test file this belongs in, when there is one.
- `flows`: the ids from "User flows" in the analysis that this case covers. Every flow needs a case, or a finding with the same `flows` field that says why it is not tested. The check refuses a list that leaves a flow out.
- **Ids are permanent.** Tests and Jira point at them. Removing a case leaves a gap, and a new case gets the next unused number. The check refuses a number below the highest one ever used.
- The reviewer is shown every field of every case, because all of it is approved. Write `given` and `expected` for a person to read.

Finish with `kensho check <ID> cases` and fix what it reports.
