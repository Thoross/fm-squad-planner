import { defineConfig } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'

// The remote store's conformance run (ADR 0020 §§1–3), apart from the unit
// tests because it needs the API stack in specs/api-stack. In a real browser,
// so CORS and the headers it hides are part of what is tested.
export default defineConfig({
  test: {
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'conformance',
          include: ['specs/**/*.conformance.spec.ts'],
          // The page's origin, and the one the stack's API allows.
          api: { port: 63416, strictPort: true },
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', headless: true }],
          },
        },
      },
    ],
  },
})
