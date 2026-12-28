import { defineConfig } from '@playwright/test'

// The signed-in journeys (ADR 0020 §7), apart from the local-mode ones because
// they need the API stack in specs/api-stack, and a build that holds the token
// seam. That build is never the one deployed, so it is made here, even in CI.
export default defineConfig({
  webServer: {
    command: 'npm run build && wrangler dev --assets build-seam --port 4174 --ip 127.0.0.1',
    url: 'http://127.0.0.1:4174',
    env: { VITE_AUTH_SEAM: 'true', WRANGLER_SEND_METRICS: 'false' },
  },
  use: { baseURL: 'http://127.0.0.1:4174' },
  // Every file goes through a route handler, so a busy machine can take over the
  // default 5s to load the app.
  expect: { timeout: 15_000 },
  testDir: 'specs',
  testMatch: '**/*.conformance.e2e.ts',
})
