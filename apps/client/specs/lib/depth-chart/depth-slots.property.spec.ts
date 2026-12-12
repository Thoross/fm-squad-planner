// The depth-slot property suite (ADR 0020 §5): any sequence of insert,
// reorder, remove and copy keeps ranks gap-free and never removes a player
// from the squad. Each step goes through the save as the active save applies
// it, so the package's Group B validators (the no-gaps rule among them) check
// every intermediate chart.
import fc from 'fast-check'
import { describe, expect, it } from 'vite-plus/test'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { positionsOf } from '#lib/formations/edits.ts'
import { changeDepth, chartOf, place, takeOutOfSlot, reorder } from '#lib/depth-chart/operations.ts'
import { inPosition } from '#lib/depth-chart/place.ts'
import { applyEdits, checkEdits } from '#lib/save/write-queue.ts'
import { chartSave } from './testing/chart-save'

const squad = chartSave(['A', 'B', 'C', 'D', 'E', 'F'].map((name) => [name, ['DC']] as const))
const positions = positionsOf(squad.save, squad.formationId).map((p) => p.id)
const players = squad.save.players.map((p) => p.id)

const pick = <T>(list: readonly T[]) =>
  fc.integer({ min: 0, max: list.length - 1 }).map((i) => list[i])

/** One chart operation, as a user could make it. */
const operation = fc.oneof(
  fc.record({
    op: fc.constant('insert' as const),
    position: pick(positions),
    player: pick(players),
    rank: fc.integer({ min: 1, max: 5 }),
  }),
  fc.record({
    op: fc.constant('reorder' as const),
    position: pick(positions),
    player: pick(players),
    by: fc.constantFrom(-1 as const, 1 as const),
  }),
  fc.record({
    op: fc.constant('remove' as const),
    position: pick(positions),
    player: pick(players),
  }),
  // Copy: a player already slotted somewhere, placed into another position.
  fc.record({
    op: fc.constant('copy' as const),
    from: fc.nat(),
    position: pick(positions),
    rank: fc.integer({ min: 1, max: 5 }),
  }),
  fc.record({
    op: fc.constant('depth' as const),
    position: pick(positions),
    depth: fc.integer({ min: 1, max: 4 }),
  }),
)

type Operation = typeof operation extends fc.Arbitrary<infer T> ? T : never

function run(save: SaveBundle, step: Operation) {
  const formation = squad.formationId
  switch (step.op) {
    case 'insert':
      return place(save, formation, step.position, step.player, step.rank)
    case 'reorder':
      return reorder(save, formation, step.position, step.player, step.by)
    case 'remove':
      return takeOutOfSlot(save, formation, step.position, step.player)
    case 'depth':
      return changeDepth(save, formation, step.position, step.depth)
    case 'copy': {
      const slotted = chartOf(save, formation).slots
      const source = slotted[step.from % Math.max(slotted.length, 1)]
      return place(save, formation, step.position, source?.player_id ?? players[0], step.rank)
    }
  }
}

describe('depth slots, any sequence of operations', () => {
  it('keep ranks gap-free, a player once per position, and never lose a player', () => {
    fc.assert(
      fc.property(fc.array(operation, { maxLength: 40 }), (steps) => {
        let save = squad.save
        for (const step of steps) {
          const { edits } = run(save, step)
          expect(checkEdits(save, edits)).toEqual([])
          save = applyEdits(save, edits)
          const chart = chartOf(save, squad.formationId)
          for (const position of chart.positions) {
            const filled = inPosition(chart, position.id)
            expect(filled.map((s) => s.rank)).toEqual(filled.map((_, i) => i + 1))
            expect(filled.length).toBeLessThanOrEqual(position.depth)
            expect(new Set(filled.map((s) => s.player_id)).size).toBe(filled.length)
          }
          expect(save.players).toEqual(squad.save.players)
          expect(save.player_positions).toEqual(squad.save.player_positions)
        }
      }),
      { numRuns: 200 },
    )
  })
})
