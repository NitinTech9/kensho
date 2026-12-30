import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// Read .env by hand: process.loadEnvFile needs Node 20.12, and Playwright runs on 20.0.
// Kensho sets BASE_URL and API_URL from .kensho/config.json, and what is already set wins.
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split('\n')) {
    const m = /^\s*([\w.]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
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
  retries: 0,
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
