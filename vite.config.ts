import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vitest/config'
import { playwright } from '@vitest/browser-playwright'
import adapter from '@sveltejs/adapter-static'
import { sveltekit } from '@sveltejs/kit/vite'

export default defineConfig({
  optimizeDeps: {
    // A symlinked dependency otherwise gets pre-bundled and edits stop
    // appearing — the failure that makes people abandon `npm link`. Excluded
    // unconditionally: it costs nothing when the package is installed
    // normally, and `mise run link` would not work without it.
    exclude: ['@thoross/fm-squad-planner-shared'],
    // The shadcn-svelte primitives' dependencies (ADR 0027), pre-bundled up
    // front: found mid-run, Vite reloads the browser-mode test page and a spec
    // file times out.
    include: ['bits-ui', 'tailwind-variants', 'cn'],
  },
  plugins: [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
      },
      // Single-page app: one fallback document, no prerendered routes.
      // The API is a separate deployment, so nothing here needs a server.
      adapter: adapter({ fallback: 'index.html' }),
    }),
  ],
  test: {
    expect: { requireAssertions: true },
    // Each browser-mode worker drives its own Chromium page, so the default
    // (one per core but one) oversubscribes the CPU; half the cores ran
    // faster. Set here, not per project: projects with different caps must
    // each get their own `sequence.groupOrder`.
    maxWorkers: '50%',
    // Every line and branch of the app is covered by a unit test. It only
    // holds across both projects, so measure with the whole suite at once.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,svelte}'],
      // The shadcn-svelte primitives are vendored and tested upstream (ADR 0027).
      exclude: ['src/**/*.d.ts', 'src/lib/components/ui/**'],
      thresholds: { 100: true },
    },
    projects: [
      {
        extends: './vite.config.ts',
        test: {
          name: 'client',
          // Motion off: bits-ui holds a closing dialog, popover or menu open
          // until its exit animation ends, and every "it closes" assertion
          // waited it out.
          setupFiles: ['./specs/setup/no-motion.ts'],
          browser: {
            enabled: true,
            provider: playwright(),
            instances: [{ browser: 'chromium', headless: true }],
          },
          // `*.browser.spec.ts` is browser mode without Svelte: the local
          // store's conformance spec needs real IndexedDB (ADR 0020 §1).
          include: [
            'specs/**/*.svelte.{test,spec}.{js,ts}',
            'specs/**/*.browser.{test,spec}.{js,ts}',
          ],
        },
      },

      {
        extends: './vite.config.ts',
        test: {
          name: 'server',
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
})
