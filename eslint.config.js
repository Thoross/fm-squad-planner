import prettier from 'eslint-config-prettier'
import path from 'node:path'
import js from '@eslint/js'
import svelte from 'eslint-plugin-svelte'
import { defineConfig, includeIgnoreFile } from 'eslint/config'
import globals from 'globals'
import ts from 'typescript-eslint'
import guardrails, { localStorePaths } from './eslint-rules/index.js'

const gitignorePath = path.resolve(import.meta.dirname, '.gitignore')

export default defineConfig(
  includeIgnoreFile(gitignorePath),
  // The shadcn-svelte agent skill, vendored as installed (skills-lock.json).
  { ignores: ['.claude/skills/'] },
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  prettier,
  svelte.configs.prettier,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // typescript-eslint strongly recommend that you do not use the no-undef lint rule on TypeScript projects.
      // see: https://typescript-eslint.io/troubleshooting/faqs/eslint/#i-get-errors-from-the-no-undef-rule-about-global-variables-not-being-defined-even-though-there-are-no-typescript-errors
      'no-undef': 'off',
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts', '**/*.svelte.js'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: ['.svelte'],
        parser: ts.parser,
      },
    },
  },
  {
    // Architecture guardrails (ADR 0002 §9, ADR 0003 §9). Both are structural
    // rules, so they hold whatever TEST is set to. The local store is the only
    // place allowed to touch IndexedDB.
    files: ['**/*.{js,ts,svelte}'],
    plugins: { guardrails },
    rules: {
      'guardrails/no-server-only-files': 'error',
      // The local store's own specs open its database directly to check what it wrote.
      'guardrails/no-indexeddb-outside-local-store': [
        'error',
        { allow: [...localStorePaths, 'specs/lib/storage/'] },
      ],
    },
  },
  {
    // Override or add rule settings here, such as:
    // 'svelte/button-has-type': 'error'
    rules: {
      // eslint-config-prettier turns this off, but 'all' never conflicts with Prettier.
      curly: ['error', 'all'],
    },
  },
  {
    // The shadcn-svelte primitives (ADR 0027). Button renders `<a {href}>` for
    // whatever href its caller passes, and callers resolve their own.
    files: ['src/lib/components/ui/**'],
    rules: { 'svelte/no-navigation-without-resolve': 'off' },
  },
)
