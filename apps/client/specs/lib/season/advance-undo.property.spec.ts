// The Advance Season + undo property suite (ADR 0020 §5): advance then undo
// restores the pre-advance save, keeping edits made in between. Both batches
// pass the package's validators against the save as they leave it, and
// survive a structuredClone round trip.
import fc from 'fast-check'
import { describe, expect, it } from 'vite-plus/test'
import {
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import { undoAdvance, YOUNGEST_AGE } from '#lib/season/undo.ts'
import { applied } from './testing/advanced'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id, player } from '#specs/fixtures/utils.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'

/** One edit a user could make between the advance and the undo. */
const between = fc.oneof(
  fc.record({ op: fc.constant('rename' as const), at: fc.nat(), name: fc.constantFrom('X', 'Y') }),
  fc.record({
    op: fc.constant('age' as const),
    at: fc.nat(),
    age: fc.option(fc.integer({ min: 14, max: 50 })),
  }),
  fc.record({ op: fc.constant('delete' as const), at: fc.nat() }),
  fc.record({ op: fc.constant('sign' as const), age: fc.option(fc.integer({ min: 14, max: 50 })) }),
  fc.record({ op: fc.constant('plan' as const) }),
  fc.record({ op: fc.constant('budget' as const), amount: fc.integer({ min: 0, max: 1e6 }) }),
  fc.record({ op: fc.constant('club' as const), name: fc.constantFrom('Club A', 'Club B') }),
)

const ages = fc.array(fc.option(fc.integer({ min: 14, max: 50 })), { minLength: 0, maxLength: 6 })

/** A stored save whose one club has players of these ages. */
function saveWith(playerAges: (number | null)[]): SaveBundle {
  const save = newSave()
  const clubId = save.clubs[0].id
  save.players = playerAges.map((age, i) => ({ ...player(clubId, `Player ${i}`), age }))
  return storedSave(save)
}

const STAMPS = new Set(['version', 'created_at', 'updated_at'])
const strip = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value), (key, v: unknown) => (STAMPS.has(key) ? undefined : v)) as T

function checked(save: SaveBundle, batch: Batch): SaveBundle {
  expect(validateBatch(batch).ok).toBe(true)
  const after = applied(save, batch)
  expect(validateSaveAfterBatch(batch, after)).toEqual([])
  expect(structuredClone(batch)).toEqual(batch)
  return after
}

describe('Advance Season then undo', () => {
  it('restores the pre-advance save, keeping edits made in between', () => {
    fc.assert(
      fc.property(ages, fc.array(between, { maxLength: 8 }), (playerAges, edits) => {
        const before = saveWith(playerAges)
        const clubId = before.clubs[0].id
        const advance = advanceSeason(before, advanceDefaults(before, clubId))
        const snapshot = advance.snapshot!
        let save = checked(before, advance)

        // What the undo should leave, apart from what it reverses: the edits.
        const expected = strip(structuredClone(before))
        const agedNow = new Map(save.players.map((p) => [p.id, p.age]))
        const editedAge = new Map<string, number | null>()

        for (const edit of edits) {
          const players = save.players
          const at = 'at' in edit ? edit.at : 0
          const target = players.length > 0 ? players[at % players.length] : undefined
          if (edit.op === 'rename' && target) {
            target.name = edit.name
            expected.players.find((p) => p.id === target.id)!.name = edit.name
          } else if (edit.op === 'age' && target) {
            target.age = edit.age
            editedAge.set(target.id, edit.age)
          } else if (edit.op === 'delete' && target) {
            save = { ...save, players: players.filter((p) => p.id !== target.id) }
            expected.players = expected.players.filter((p) => p.id !== target.id)
            editedAge.delete(target.id)
          } else if (edit.op === 'sign') {
            const signed = { ...player(clubId, 'Signed'), age: edit.age, version: 1 }
            save.players.push(signed)
            expected.players.push(strip(signed))
            editedAge.set(signed.id, edit.age)
          } else if (edit.op === 'plan' && save.transfer_plans.length === 0) {
            const planId = id()
            save.transfer_plans.push({
              id: planId,
              season_id: snapshot.created_season_id,
              notes: null,
              version: 1,
            })
            if (players.length > 0) {
              save.transfer_plan_sales.push({
                id: id(),
                plan_id: planId,
                player_id: players[0].id,
                priority: 'high',
                notes: null,
                version: 1,
              })
            }
          } else if (edit.op === 'budget') {
            save.seasons.find((s) => s.id === snapshot.created_season_id)!.wage_budget = edit.amount
          } else if (edit.op === 'club') {
            save.clubs[0].name = edit.name
            expected.clubs[0].name = edit.name
          }
        }
        // A sale of a deleted player goes with them, as the store's cascade does.
        const ids = new Set(save.players.map((p) => p.id))
        save.transfer_plan_sales = save.transfer_plan_sales.filter((s) => ids.has(s.player_id))

        const after = strip(checked(save, undoAdvance(save, snapshot)))

        for (const p of expected.players) {
          const aged = snapshot.aged_player_ids.includes(p.id)
          if (editedAge.has(p.id)) {
            const age = editedAge.get(p.id)!
            p.age = age === null || !aged ? age : Math.max(YOUNGEST_AGE, age - 1)
          } else if (aged) {
            p.age = Math.max(YOUNGEST_AGE, agedNow.get(p.id)! - 1)
          }
        }
        expect(after).toEqual(expected)
      }),
      { numRuns: 200 },
    )
  })
})
