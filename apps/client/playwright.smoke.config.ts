import { defineConfig } from '@playwright/test'

// The smoke against deployed staging and its real Kinde (ADR 0020 §8). CI runs
// it after a staging deploy (.github/workflows/staging-smoke.yml, which lists
// the environment variables it needs).
export default defineConfig({
  testDir: 'specs',
  testMatch: '**/*.smoke.ts',
  // The session's first access token has to outlive the test and its clean-up step.
  timeout: 5 * 60_000,
  // The API and its database can both be asleep.
  expect: { timeout: 30_000 },
  use: { actionTimeout: 30_000, screenshot: 'only-on-failure' },
  // CI's logs are public, so no trace: it would hold the session.
  reporter: 'list',
})
