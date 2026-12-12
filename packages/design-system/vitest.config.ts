import { playwright } from 'vite-plus/test/browser-playwright'
import { defineConfig, mergeConfig } from 'vite-plus'
import base from './vite.config.ts'

export default mergeConfig(
  base,
  defineConfig({
    test: {
      expect: { requireAssertions: true },
      // Each browser-mode worker drives its own Chromium page, so the default
      // (one per core but one) oversubscribes the CPU; half the cores ran
      // faster.
      maxWorkers: '50%',
      // Every line and branch of our own code is covered. It only holds across
      // both projects, so measure with the whole suite at once.
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,svelte}'],
        // The shadcn-svelte primitives are vendored and tested upstream (client
        // ADR 0027).
        exclude: ['src/**/*.d.ts', 'src/lib/components/ui/**'],
        thresholds: { 100: true },
      },
      projects: [
        {
          extends: './vitest.config.ts',
          test: {
            name: 'browser',
            // Motion off: bits-ui holds a closing popover open until its exit
            // animation ends, and every "it closes" assertion waited it out.
            setupFiles: ['./specs/setup/no-motion.ts'],
            browser: {
              enabled: true,
              provider: playwright(),
              instances: [{ browser: 'chromium', headless: true }],
            },
            // `*.browser.spec.ts` is browser mode without Svelte: the token and
            // stylesheet specs read computed styles.
            include: [
              'specs/**/*.svelte.{test,spec}.{js,ts}',
              'specs/**/*.browser.{test,spec}.{js,ts}',
            ],
          },
        },
        {
          extends: './vitest.config.ts',
          test: {
            name: 'node',
            environment: 'node',
            include: ['specs/**/*.{test,spec}.{js,ts}'],
            exclude: [
              'specs/**/*.svelte.{test,spec}.{js,ts}',
              'specs/**/*.browser.{test,spec}.{js,ts}',
            ],
          },
        },
      ],
    },
  }),
)
