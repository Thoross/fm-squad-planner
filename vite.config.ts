import { defineConfig } from 'vite-plus'

// The root config owns formatting and linting for every workspace; `vp check`
// reads only this one. In the client and the design system Prettier formats
// .svelte and ESLint lints it, with their own configs. Oxfmt can format .svelte
// too, but its output differs from Prettier's, so `fmt` ignores those files.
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
    ignorePatterns: [...ignorePatterns, '**/*.svelte'],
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
