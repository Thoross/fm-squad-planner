// The import-merge property suite (ADR 0020 §5): every proposal's batch passes
// `validateBatch` and `validateSaveAfterBatch`, and re-importing the file just
// imported proposes no changes. An import never deletes a player.
import fc from 'fast-check'
import { describe, expect, it } from 'vite-plus/test'
import {
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { normaliseName } from '@thoross/fm-squad-planner-shared/import-format'
import { buildBatch, countsOf } from '#lib/import/batch.ts'
import { UNDECIDED, clubSlice, propose, type Decisions } from '#lib/import/propose.ts'
import { applied } from '../season/testing/advanced'
import { fileRows } from './testing/club'
import { storedSave } from '#specs/fixtures/storedSave.ts'

const half = fc.integer({ min: 0, max: 10 }).map((n) => n / 2)

/** A canonical row, sometimes invalid (CA above potential), sometimes sparse. */
const row = fc
  .record(
    {
      // The fixture save's players are among the names, so some rows match.
      name: fc.constantFrom(
        'Alan Able',
        'alan  ABLE',
        'Bob Baker',
        'Cat Cole',
        'Dan Dee',
        'Éva Ek',
        'Eva Ek',
      ),
      positions: fc.subarray(['GK', 'DCR', 'DC', 'DL', 'DM', 'MC', 'AMR', 'ST'], { minLength: 1 }),
      current_ability_stars: half,
      current_ability_scale: fc.constantFrom('first_team', 'youth'),
      potential: fc.tuple(half, half),
      age: fc.integer({ min: 14, max: 40 }),
      nationality: fc.constantFrom('GB-ENG', 'FR', null),
      ownership: fc.constantFrom('owned', 'on_loan'),
      wage_amount: fc.integer({ min: 0, max: 400_000 }),
      wage_period: fc.constantFrom('per_week', 'per_annum'),
    },
    {
      requiredKeys: [
        'name',
        'positions',
        'current_ability_stars',
        'current_ability_scale',
        'potential',
      ],
    },
  )
  .map(({ potential: [a, b], wage_amount, wage_period, ...rest }) => ({
    ...rest,
    potential_floor: Math.min(a, b),
    potential_ceiling: Math.max(a, b),
    // A wage is supplied whole or not at all.
    ...(wage_amount !== undefined && wage_period !== undefined ? { wage_amount, wage_period } : {}),
  }))

/** One file: names unique by matching key, as a squad export's are. */
const file = fc.uniqueArray(row, { selector: (r) => normaliseName(r.name), maxLength: 8 })

/** Untick each of `unticked`, wrapping round the file. */
function decisionsFor(rows: number, unticked: readonly number[]): Decisions {
  return Object.fromEntries(
    unticked.filter(() => rows > 0).map((n) => [n % rows, { ...UNDECIDED, included: false }]),
  )
}

/** The batch checked by the package, then applied as the store would. */
function commit(save: SaveBundle, batch: Batch): SaveBundle {
  const parsed = validateBatch(batch)
  expect(parsed.ok).toBe(true)
  if (!parsed.ok) {
    throw new Error('unreachable')
  }
  const after = applied(save, parsed.value)
  expect(validateSaveAfterBatch(parsed.value, after)).toEqual([])
  return after
}

describe('importing a file', () => {
  it('passes the package’s validators, deletes nobody, and proposes nothing on re-import', () => {
    fc.assert(
      fc.property(file, fc.array(fc.nat(), { maxLength: 3 }), (raws, unticked) => {
        const save = storedSave()
        const clubId = save.clubs[0]!.id
        const rows = fileRows(...raws)
        const decisions = decisionsFor(rows.length, unticked)

        const proposal = propose(rows, clubSlice(save, clubId), decisions)
        expect(countsOf(proposal).ambiguous).toEqual([])
        const batch = buildBatch(proposal, clubSlice(save, clubId))
        expect(batch.writes.every((w) => w.op !== 'delete')).toBe(true)
        if (batch.writes.length === 0) {
          return
        }

        const after = commit(save, batch)
        expect(after.players.length).toBeGreaterThanOrEqual(save.players.length)

        const again = propose(rows, clubSlice(after, clubId), decisions)
        expect(buildBatch(again, clubSlice(after, clubId)).writes).toEqual([])
        expect(countsOf(again)).toMatchObject({ updated: 0, added: 0, ambiguous: [] })
      }),
    )
  })
})
