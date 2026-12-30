# Writing API tests with Playwright

## Where

One file per resource: `<paths.api>/<resource>.spec.ts`. Extend the file that already covers the endpoint. Import `test` and `expect` from the project's fixtures file when it has one.

Every test names its case in the title as `<ticket>:TC-<id>`. A case counts as proven only when a test with its name in the title ran and passed.

## Shape

```ts
import { test, expect } from '../support/fixtures';

test.describe('Cancel an order', () => {
  test('ABC-123:TC-2 cancels an unshipped order and saves it', async ({ request }) => {
    const created = await request.post('/api/orders', { data: { sku: 'BOOK-1', quantity: 1 } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();

    const response = await request.post(`/api/orders/${id}/cancel`);
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({ id, status: 'cancelled' });

    const saved = await request.get(`/api/orders/${id}`);
    expect((await saved.json()).status).toBe('cancelled');
  });

  test('ABC-123:TC-3 refuses a request that is not signed in', async ({ anonymous }) => {
    const response = await anonymous.post('/api/orders/1/cancel');
    expect(response.status()).toBe(401);
  });
});
```

## Rules

1. **One exact status.** `expect(response.status()).toBe(409)`. Never a list of accepted codes, a range, a pattern, `ok()` or a 5xx.
2. **Check what matters in the body**, with the values this test sent. `toBeDefined()` alone proves little.
3. **After a change, read it back** through the API (or the database if the project has a helper). `expected.persisted` says how.
4. **After a refusal, check nothing changed** when the case is about protecting data.
5. **Not signed in** means the `anonymous` fixture, or a new request context with an empty `storageState`.
6. **Each test makes its own data** and works alone and in any order. Clean up only what it created. If data cannot be created, look it up by the conditions in `given` and fail with a clear message when there is none. Never hard-code an id.
7. **No `if` around a check, no fixed waits, no response-time limits.** For something that finishes later, use `await expect.poll(async () => ...).toBe(...)`.
8. **Sign-in details come from `process.env`.**
9. **A case with `knownBug`:** write the correct assertion and put `test.fail(true, '<the reason>')` first in the test. The run stays green while the bug exists, and turns red when it is fixed so you can remove the mark. `test.fail` on a case without an approved `knownBug` is refused, and so is a skipped test: neither proves the case.
11. **No retries, no `try`/`catch` around a check, no check of a fixed value** such as `expect(true)`. The run uses no retries, so a test that passes only sometimes is a failing test.
10. **Keep the request visible in the test.** Share setup through fixtures, but do not hide the call being tested in a helper.
