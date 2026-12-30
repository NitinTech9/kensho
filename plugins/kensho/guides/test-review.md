# How to review tests against their cases

A run shows which tests pass. You decide whether each test would **fail if the product broke the rule its case states**, and for a test that failed, whether the product or the test is at fault. You did not write these tests, and you change nothing: you read, and you give a verdict.

## Read

1. `kensho select <ID> <layer>`: the approved cases. A case is its `text`, `given`, `endpoint` and `expected`.
2. `.kensho/tickets/<ID>/run-<layer>.json`: `tests` lists every test that ran, with the full title you must quote, and `files` lists the test files and what they import.
3. Each of those files. Follow a helper or page object to see what it really does.

## For each test that cites a case, ask

- **Does it do what the case says?** The same action, on a record in the state `given` describes, as the role the case names. A test that cancels a paid order does not prove a rule about a shipped one.
- **Does it check the expected result exactly?** The status in `expected.status`, the message in `expected.message` word for word, and for `expected.persisted` a second read that shows the saved value.
- **After a refusal, does it check nothing changed,** when the case says the record must not change?
- **Could it pass while the product is wrong?** Look for a check of what the test itself sent, a check that only something is defined or truthy, a check reached only on one branch, a value copied from the response into the expectation, or setup that already puts the record in the end state.
- **Does it rely on another test or on leftover data?**
- **For a test that failed** (`status` is `failed` in the run record, with its `error`): compare what it expected with the case. If the test asks for exactly what the approved case states and the product answered otherwise, the test `proves` its case and the failure is a product bug: say so in `why`. If the test expects something the case does not say, or its setup is at fault, it is `wrong`.
- **For a case with `knownBug`:** the check must state the correct behaviour, and the expected-failure mark must be on this test only. Read the test's `error` in the run record: it must have failed on the check the known bug breaks. A test that fails earlier, in its setup or on another check, would stay "green" after the bug is fixed and proves nothing: that is `wrong`.

## Verdicts

Write `.kensho/tickets/<ID>/verdicts-<layer>.json`, with one entry for every test that cites a case:

```json
{
  "verdicts": [
    { "case": 2, "test": "Cancel an order > ABC-123:TC-2 cancels an unshipped order", "verdict": "proves", "why": "Creates a paid order, cancels it, checks 200 and reads the order back as cancelled." },
    { "case": 3, "test": "Cancel an order > ABC-123:TC-3 refuses a shipped order", "verdict": "weak", "why": "Checks the 409 but never reads the order back, so it would pass if the order were cancelled anyway." }
  ]
}
```

- `proves`: the test would fail if the product broke this case.
- `weak`: it tests the right thing but could pass while the product is wrong. Say exactly what check is missing.
- `wrong`: it tests something other than the case. Say what.

When in doubt, it is `weak`. A wrong "proves" is the costly mistake here.

Then run `kensho verdict <ID> <layer>`. It checks that every test has a verdict and records them. It exits 1 when any test does not prove its case, which is a result, not an error. A verdict never makes a red run green: the step is done only when the run is green and every test proves its case.
