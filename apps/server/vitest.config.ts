// vitest.config.ts
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite-plus'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // Every test lives under specs/, mirroring the src/ path it covers. A test
    // left in src/ is not run, and would be compiled into dist/ by the build.
    include: ['specs/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Process entrypoints hold only wiring: they call a covered function and
      // exit on failure. Everything they call is covered.
      exclude: ['src/index.ts', 'src/sweep.ts', 'src/db/migrate-cli.ts'],
      // 100% of src/, enforced. The database specs are part of it, so the total
      // is only reachable with the test database env set (see CLAUDE.md).
      thresholds: { 100: true },
    },
  },
})
