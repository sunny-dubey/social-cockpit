import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests/e2e', timeout: 30_000, fullyParallel: true, workers: 3,
  // GitHub keeps the trace of a failed test, which shows the page at each step.
  use: { trace: process.env.CI ? 'retain-on-failure' : 'off' },
});
