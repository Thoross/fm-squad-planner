/**
 * The drift test.
 *
 * Server ADR 0002 stores every closed vocabulary as **checked text** rather
 * than a Postgres enum, precisely so that the database and this module can
 * agree on one spelling. Nothing enforces that agreement at runtime: a value
 * renamed here and not in the DDL produces rows the database rejects, and a
 * value renamed there and not here produces rows the module rejects. This test
 * is the only place that drift is catchable (client ADR 0001).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vite-plus/test'
import {
  VOCABULARIES,
  VOCABULARY_COLUMN_ALIASES,
  type VocabularyName,
} from '../src/vocabularies.js'

const ddl = readFileSync(
  fileURLToPath(new URL('./fixtures/ddl-vocabularies.sql', import.meta.url)),
  'utf8',
)

/** Every `check (column in ('a','b'))` in the fixture, as column -> values. */
function parseCheckedText(sql: string): Map<string, string[]> {
  const found = new Map<string, string[]>()
  const pattern = /check \(([a-z_]+) in \(([^)]*)\)\)/gu
  for (const match of sql.matchAll(pattern)) {
    const column = match[1]
    const values = (match[2] ?? '')
      .split(',')
      .map((value) => value.trim().replace(/^'|'$/gu, ''))
      .filter((value) => value !== '')
    if (column === undefined) continue
    const existing = found.get(column)
    // Two columns may check the same vocabulary; they must agree with each other.
    if (existing !== undefined) expect(values).toEqual(existing)
    found.set(column, values)
  }
  return found
}

const checked = parseCheckedText(ddl)

/** The DDL column name a vocabulary is checked under, aliases resolved. */
function vocabularyOfColumn(column: string): VocabularyName | undefined {
  if (column in VOCABULARIES) return column as VocabularyName
  return VOCABULARY_COLUMN_ALIASES[column as keyof typeof VOCABULARY_COLUMN_ALIASES]
}

describe('the closed vocabularies match the DDL', () => {
  it('parsed the fixture at all', () => {
    // A fixture that stopped parsing would make every assertion below vacuous.
    expect(checked.size).toBeGreaterThanOrEqual(Object.keys(VOCABULARIES).length)
  })

  it.each(Object.keys(VOCABULARIES) as VocabularyName[])(
    '%s is spelled and ordered exactly as the DDL checks it',
    (name) => {
      const column = checked.get(name)
      expect(column, `no check (${name} in (…)) in the DDL fixture`).toBeDefined()
      expect([...VOCABULARIES[name]]).toEqual(column)
    },
  )

  it('has a vocabulary for every checked column in the DDL', () => {
    const unmapped = [...checked.keys()].filter(
      (column) => vocabularyOfColumn(column) === undefined,
    )
    expect(
      unmapped,
      'the DDL checks a vocabulary this package does not define — add it to VOCABULARIES, or alias the column',
    ).toEqual([])
  })

  it('aliases resolve to a vocabulary that agrees with the aliased column', () => {
    for (const [column, name] of Object.entries(VOCABULARY_COLUMN_ALIASES)) {
      const aliased = checked.get(column)
      expect(aliased, `no check (${column} in (…)) in the DDL fixture`).toBeDefined()
      expect([...VOCABULARIES[name]]).toEqual(aliased)
    }
  })

  it('defines no vocabulary twice under two names', () => {
    const spellings = Object.values(VOCABULARIES).map((values) => values.join('|'))
    expect(new Set(spellings).size).toBe(spellings.length)
  })
})
