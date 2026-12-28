import tailwindcss from '@tailwindcss/vite'
import { defineConfig, lazyPlugins } from 'vite-plus'
import { playwright } from 'vite-plus/test/browser-playwright'
import adapter from '@sveltejs/adapter-static'
import { sveltekit } from '@sveltejs/kit/vite'

export default defineConfig({
  optimizeDeps: {
    // A symlinked dependency otherwise gets pre-bundled and edits stop
    // appearing — the failure that makes people abandon `npm link`. Excluded
    // unconditionally: it costs nothing when the package is installed
    // normally, and `mise run link` would not work without it.
    exclude: ['@thoross/fm-squad-planner-shared', '@thoross/fm-squad-planner-design-system'],
    // The design system ships Svelte and TypeScript source that this app
    // compiles (ADR 0028), and its flags are an `import.meta.glob` that only
    // Vite's own transform expands, so the package is never pre-bundled. Its
    // dependencies are, up front: found mid-run, Vite reloads the browser-mode
    // test page and a spec file times out. It is a workspace, so they resolve
    // from the root node_modules by their own names.
    include: [
      'bits-ui',
      '@kinde-oss/kinde-auth-pkce-js',
      'tailwind-variants',
      'cn',
      '@internationalized/date',
      'zod',
      '@lucide/svelte/icons/arrow-right',
      '@lucide/svelte/icons/calendar',
      '@lucide/svelte/icons/check',
      '@lucide/svelte/icons/chevron-down',
      '@lucide/svelte/icons/chevron-left',
      '@lucide/svelte/icons/chevron-right',
      '@lucide/svelte/icons/chevron-up',
      '@lucide/svelte/icons/circle',
      '@lucide/svelte/icons/circle-question-mark',
      '@lucide/svelte/icons/loader-2',
      '@lucide/svelte/icons/minus',
      '@lucide/svelte/icons/monitor',
      '@lucide/svelte/icons/moon',
      '@lucide/svelte/icons/sun',
      '@lucide/svelte/icons/user',
    ],
  },
  server: {
    proxy: {
      // Stands in for the API proxy Worker (server ADR 0013): the local API
      // answers 404 without its origin secret. Lowercase, so it replaces any
      // value the browser sent.
      '/v1': {
        target: 'http://localhost:8080',
        headers: { 'x-origin-auth': process.env.ORIGIN_SECRET ?? '' },
      },
    },
  },
  plugins: lazyPlugins(() => [
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes('node_modules') ? undefined : true,
      },
      // Single-page app: one fallback document, no prerendered routes.
      // The API is a separate deployment, so nothing here needs a server.
      // The token seam's build goes elsewhere, so it is never deployed (ADR 0020 §7).
      adapter: adapter({
        fallback: 'index.html',
        pages: process.env.VITE_AUTH_SEAM === 'true' ? 'build-seam' : 'build',
      }),
    }),
  ]),
  test: {
    expect: { requireAssertions: true },
    // The design system ships source (ADR 0028). Left to Node, a node-project
    // spec that reaches it fails on its `.svelte` imports and on the flag
    // `.svg` URLs its `import.meta.glob` expands to, so Vite transforms both
    // like the app's own code.
    server: { deps: { inline: ['@thoross/fm-squad-planner-design-system', /flag-icons/] } },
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
      exclude: ['src/**/*.d.ts'],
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
          // Files share a worker, about twice as fast. It holds while no node
          // spec uses vi.mock or leaves module state behind for the next file.
          isolate: false,
          include: ['specs/**/*.{test,spec}.{js,ts}'],
          exclude: [
            'specs/**/*.svelte.{test,spec}.{js,ts}',
            'specs/**/*.browser.{test,spec}.{js,ts}',
            // Needs the API stack: vite.conformance.config.ts.
            'specs/**/*.conformance.spec.ts',
          ],
        },
      },
    ],
  },
})
