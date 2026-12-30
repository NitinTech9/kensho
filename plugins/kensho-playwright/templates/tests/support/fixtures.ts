import { test as base, expect, type APIRequestContext } from '@playwright/test';

// Import test and expect from here. Add your page objects and test data helpers as fixtures.
export const test = base.extend<{ anonymous: APIRequestContext }>({
  /** Sends API requests without the saved sign-in. */
  anonymous: async ({ playwright, baseURL }, use) => {
    const context = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
    await use(context);
    await context.dispose();
  },
});

export { expect };
