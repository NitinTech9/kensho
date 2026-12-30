# Fixing a failing Playwright test

1. Run only that test: `npx playwright test <file> -g "<title>" --reporter=line`. Read the whole error, including the "Received" value and the call log.
2. A failure saves `error-context.md` with the page as it was, under `test-results/`. Read it before guessing. `npx playwright show-trace <trace.zip>` opens the full recording for the user.
3. Find the cause:

| You see | Usually | Do |
|---|---|---|
| `strict mode violation` | the locator matches several elements | make it specific: a role with a name, or inside its row |
| Timeout waiting for a locator | the text or role changed, the page is another one, or the step before failed | compare with the page snapshot |
| Passes alone, fails with others | tests share data | give each test its own |
| Passes sometimes | a missing `await`, or a check that looks once | use a check that waits |
| 401 or a sign-in page | the saved session expired | delete `.auth/` and run again |
| Expected and received differ | the product changed, or has a bug | check the ticket and code **before** touching the expected value |
| `ECONNREFUSED` | the app is not running | start it, the test is fine |

4. Change the cause, not the symptom. A longer timeout, a fixed wait, `force: true`, or a looser check hides the problem.
5. For a flaky test, prove the fix: `npx playwright test <file> --repeat-each=10`. Never add retries: `kensho-playwright run` uses none.
