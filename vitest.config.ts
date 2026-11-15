// vitest.config.ts
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    // `npm run build` emits compiled tests into dist/. Run only the sources.
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
})
