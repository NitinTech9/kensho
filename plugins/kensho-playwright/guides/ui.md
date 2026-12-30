# Writing UI tests with Playwright

## 1. Look at the real screen first

Never guess a selector or a message from the code. Write a throwaway test at `<paths.ui>/_explore.spec.ts` that walks the flow and prints what is there:

```ts
import { test } from '../support/fixtures';

test('explore', async ({ page }) => {
  await page.goto('/orders');
  console.log(await page.locator('body').ariaSnapshot());
  await page.getByRole('row', { name: '1042' }).getByRole('button', { name: 'Cancel' }).click();
  console.log(await page.locator('body').ariaSnapshot());
});
```

Run it with `npx playwright test _explore --project=ui --reporter=line`. The snapshot lists roles, names and text: the same things `getByRole` and `getByText` look for. Explore with data you created, because these clicks are real. **Delete the file when you are done.**

## 2. Where

- Tests: `<paths.ui>/<feature>.spec.ts`. Extend the file that already covers the screen. Every test names its case in the title as `<ticket>:TC-<id>`.
- Page objects: `<paths.pages>/<Screen>Page.ts`, one per screen. Reuse one that exists.

```ts
import type { Locator, Page } from '@playwright/test';

export class OrdersPage {
  readonly message: Locator;

  constructor(private readonly page: Page) {
    this.message = page.getByRole('status');
  }

  row(id: number) {
    return this.page.getByRole('row', { name: String(id) });
  }

  async open() {
    await this.page.goto('/orders');
  }

  async cancel(id: number) {
    await this.row(id).getByRole('button', { name: 'Cancel' }).click();
  }
}
```

```ts
test('ABC-123:TC-1 a manager cancels an order before it ships', async ({ page, request }) => {
  const created = await request.post('/api/orders', { data: { sku: 'BOOK-1', quantity: 1 } });
  const { id } = await created.json();
  const orders = new OrdersPage(page);

  await orders.open();
  await orders.cancel(id);

  await expect(orders.message).toHaveText('Order cancelled');
  await expect(orders.row(id)).toContainText('Cancelled');
  await page.reload();
  await expect(orders.row(id)).toContainText('Cancelled');
});
```

## 3. Rules

1. **Find things as a user does:** `getByRole` with a name, then `getByLabel`, `getByText`, then `getByTestId`. No XPath and no position in the page.
2. **Page objects hold locators and actions. Checks stay in the test**, so a reader sees what it proves.
3. **Await every action and every `expect(locator)`.** Use checks that wait, such as `toBeVisible` and `toHaveText`. Never a fixed wait or `networkidle`.
4. **Check the exact text** the user sees.
5. **To prove something is absent, first prove the page loaded.** Check a nearby element, then `toBeHidden()` or `toHaveCount(0)`.
6. **After saving, reload and check again.** After cancelling, check nothing changed.
7. **Set up through the API, test through the screen.** Each test makes its own data and works in any order.
8. **Roles:** sign in as that role with its own saved session. Check both that the allowed role can and that the other cannot.
9. **No `if` around a check.** Make the test create the state it needs.
10. **A case with `knownBug`:** write the correct check and put `test.fail(true, '<the reason>')` first in the test. `test.fail` on any other case is refused, and so is a skipped test.
11. **No retries, no `force: true`, no `try`/`catch` around a check.** The run uses no retries, so a test that passes only sometimes is a failing test.
