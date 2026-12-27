import { defineConfig } from '@playwright/test'

// Journeys run against build/ served by wrangler.jsonc, the same Workers static
// assets config and SPA fallback that staging uses (ADR 0011). In CI, build/ is
// the artifact the deploy jobs ship, so Playwright must not rebuild it.
const serve = 'wrangler dev --port 4173 --ip 127.0.0.1'

export default defineConfig({
  webServer: {
    command: process.env.CI ? serve : `npm run build && ${serve}`,
    url: 'http://127.0.0.1:4173',
    env: { WRANGLER_SEND_METRICS: 'false' },
  },
  use: { baseURL: 'http://127.0.0.1:4173' },
  testDir: 'specs',
  testMatch: '**/*.e2e.{ts,js}',
  // Needs the API stack: playwright.conformance.config.ts.
  testIgnore: '**/*.conformance.e2e.ts',
})
