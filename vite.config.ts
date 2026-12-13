import { defineConfig } from 'vite-plus'

// The root config owns formatting and linting for every workspace; `vp check`
// reads only this one. Oxfmt and Oxlint cannot parse .svelte files, so in the
// client and the design system Prettier still formats .svelte and ESLint
// still lints, with their own configs.
const ignorePatterns = [
  '**/dist/**',
  '**/coverage/**',
  '**/.svelte-kit/**',
  '**/.wrangler/**',
  '**/.claude/**',
  '**/docs/**',
  'apps/client/static/**',
  'packages/shared/src/catalogue/fm26-roles.json',
  'packages/shared/src/catalogue/nations.json',
  'packages/design-system/mirror/**',
  'packages/design-system/storybook-static/**',
  'packages/design-system/stories/*.stories.ts',
]

export default defineConfig({
  fmt: {
    // The style every package's Prettier config used.
    singleQuote: true,
    semi: false,
    trailingComma: 'all',
    printWidth: 100,
    useTabs: false,
    ignorePatterns,
  },
  lint: {
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true },
    ignorePatterns,
    overrides: [
      {
        // tsc leaves the `@/` alias as written, so in the server's src/ it
        // would fail at runtime with ERR_MODULE_NOT_FOUND. Specs may use it.
        files: ['apps/server/src/**/*.ts'],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [{ group: ['@/**'], message: 'Use a relative import in src/.' }] },
          ],
        },
      },
      {
        // Specs pass mocked methods to expect().
        files: ['**/specs/**', '**/test/**'],
        rules: { 'typescript/unbound-method': 'off' },
      },
    ],
  },
})
