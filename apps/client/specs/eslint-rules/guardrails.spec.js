import { describe, expect, it } from 'vite-plus/test'
import { Linter } from 'eslint'
import guardrails, { localStorePaths } from '../../eslint-rules/index.js'

// The two architecture guardrails (ADR 0002 §9, ADR 0003 §9, ADR 0020). They
// run through ESLint's own Linter so the test exercises the rule the way
// `npm run lint` does, with the filename it would be given.

/** @type {import('eslint').Linter.RulesRecord} */
const RULES = {
  'guardrails/no-server-only-files': 'error',
  'guardrails/no-indexeddb-outside-local-store': ['error', { allow: localStorePaths }],
}

const linter = new Linter({ configType: 'flat' })
const config = [
  { files: ['**/*.ts', '**/*.js', '**/*.svelte'], plugins: { guardrails }, rules: RULES },
]

/**
 * @param {string} code
 * @param {string} filename
 */
function lint(code, filename) {
  return linter
    .verify(code, config, { filename })
    .filter((message) => message.ruleId?.startsWith('guardrails/'))
    .map((message) => message.ruleId)
}

describe('no-server-only-files', () => {
  // SvelteKit treats these as server-only, and its detection is switched off
  // under test, so this lint rule is the only check that holds in Vitest.
  it.each([
    'src/lib/save.server.ts',
    'src/lib/save.server.js',
    'src/routes/+page.server.ts',
    'src/lib/server/db.ts',
    'src/lib/deep/server/nested.ts',
  ])('fails %s', (filename) => {
    expect(lint('export {}', filename)).toEqual(['guardrails/no-server-only-files'])
  })

  it.each(['src/lib/server.ts', 'src/lib/serverish.ts', 'src/routes/+page.svelte'])(
    'passes %s',
    (filename) => {
      expect(lint('export {}', filename)).toEqual([])
    },
  )

  it('fires whether or not TEST=true is set', () => {
    const before = process.env.TEST
    try {
      delete process.env.TEST
      expect(lint('export {}', 'src/lib/save.server.ts')).toEqual([
        'guardrails/no-server-only-files',
      ])
      process.env.TEST = 'true'
      expect(lint('export {}', 'src/lib/save.server.ts')).toEqual([
        'guardrails/no-server-only-files',
      ])
    } finally {
      if (before === undefined) {
        delete process.env.TEST
      } else {
        process.env.TEST = before
      }
    }
  })
})

describe('no-indexeddb-outside-local-store', () => {
  it.each([
    "indexedDB.open('fmsp-local')",
    "window.indexedDB.open('fmsp-local')",
    "globalThis.indexedDB.open('fmsp-local')",
    'const db = indexedDB',
    'const { indexedDB } = window',
    'const { indexedDB: idb } = globalThis',
    'let idb; ({ indexedDB: idb } = self)',
  ])('fails %s in an ordinary module', (code) => {
    expect(lint(code, 'src/lib/save-state.ts')).toEqual([
      'guardrails/no-indexeddb-outside-local-store',
    ])
  })

  it('allows the local store file and its folder', () => {
    const code = "indexedDB.open('fmsp-local')"
    expect(lint(code, 'src/lib/storage/local.ts')).toEqual([])
    expect(lint(code, 'src/lib/storage/local/db.ts')).toEqual([])
  })

  it('ignores a property that merely shares the name', () => {
    expect(lint('const x = { indexedDB: true }; x.indexedDB', 'src/lib/flag.ts')).toEqual([])
    expect(lint('const { indexedDB } = settings', 'src/lib/flag.ts')).toEqual([])
  })
})
