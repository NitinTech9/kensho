import { defineConfig, devices } from '@playwright/test';

try {
  process.loadEnvFile('.env');
} catch {
  // no .env file: use the environment as it is
}

const baseURL = process.env.BASE_URL || 'http://localhost:3000';
const apiURL = process.env.API_URL || baseURL;

// With TEST_USER set, tests/auth.setup.ts signs in once and every test starts signed in.
const signIn = Boolean(process.env.TEST_USER);
const session = signIn ? { storageState: '.auth/user.json' } : {};
const dependencies = signIn ? ['setup'] : [];

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    ...(signIn ? [{ name: 'setup', testMatch: 'auth.setup.ts', use: { baseURL } }] : []),
    { name: 'api', testDir: 'tests/api', use: { baseURL: apiURL, ...session }, dependencies },
    { name: 'ui', testDir: 'tests/ui', use: { ...devices['Desktop Chrome'], baseURL, ...session }, dependencies },
  ],
});
