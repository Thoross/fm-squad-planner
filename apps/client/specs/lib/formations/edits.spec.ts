import { describe, expect, it } from 'vite-plus/test'
import {
  ENTITY_SCHEMAS,
  validateSaveAfterBatch,
  type Formation,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { PRESETS } from '#lib/formations/presets.ts'
import { positionsFor } from '#lib/formations/shape.ts'
import {
  addFormation,
  deleteFormation,
  formationsOf,
  playersOnChart,
  positionsOf,
  whoLeavesTheChart,
  moveFormation,
  renameFormation,
  switchFormation,
} from '#lib/formations/edits.ts'
import { applyEdits, type Edit } from '#lib/save/write-queue.ts'
import { id, player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

const [fourFourTwo, fourTwoThreeOne, holding] = PRESETS

/** `save` with a formation per preset given, at sort orders 0, 1, … and none active. */
function withFormations(save: SaveBundle, ...presets: typeof PRESETS): Formation[] {
  const club = save.clubs[0]
  return presets.map((preset, index) => {
    const formation = ENTITY_SCHEMAS.formation.parse({
      id: id(),
      club_id: club.id,
      name: preset.name,
      sort_order: index,
    })
    save.formations.push(formation)
    save.formation_positions.push(...positionsFor(formation.id, preset.slots))
    return formation
  })
}

/** `edits` applied, checked against the save-wide rules as a batch would be. */
function apply(save: SaveBundle, edits: readonly Edit[]): SaveBundle {
  const after = applyEdits(save, edits)
  const batch = {
    batch_id: id(),
    writes: edits.map((edit) => ({ ...edit, version: 1 })),
  } as never
  expect(validateSaveAfterBatch(batch, after)).toEqual([])
  return after
}

const activeOf = (save: SaveBundle) => save.clubs[0].active_formation_id
const tabs = (save: SaveBundle) => formationsOf(save, save.clubs[0].id).map((f) => f.name)

describe('formationsOf', () => {
  it("lists the club's formations in tab order, and no other club's", () => {
    const save = newSave()
    const [a, b] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    a.sort_order = 5
    save.formations.push({ ...b, id: id(), club_id: id(), name: 'Elsewhere' })
    expect(formationsOf(save, save.clubs[0].id).map((f) => f.name)).toEqual(['4-2-3-1', '4-4-2'])
  })
})

describe('addFormation', () => {
  it('creates the formation and its eleven, as the first tab, and makes it active', () => {
    const save = newSave()
    const after = apply(save, addFormation(save, save.clubs[0], 'Mine', fourFourTwo.slots))
    expect(tabs(after)).toEqual(['Mine'])
    const added = after.formations[0].id
    expect(activeOf(after)).toBe(added)
    expect(positionsOf(after, added).map((p) => p.slot_code)).toEqual([
      'GK',
      'DL',
      'DCL',
      'DCR',
      'DR',
      'ML',
      'MCL',
      'MCR',
      'MR',
      'STL',
      'STR',
    ])
  })

  it('appends after the last tab', () => {
    const save = newSave()
    const [first] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    first.sort_order = 7
    const edits = addFormation(save, save.clubs[0], '  New  ', holding.slots)
    expect(tabs(apply(save, edits))).toEqual(['4-2-3-1', '4-4-2', 'New'])
  })
})

describe('switchFormation', () => {
  it('moves the active pointer', () => {
    const save = newSave()
    const [, second] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    expect(activeOf(apply(save, switchFormation(save.clubs[0], second.id)))).toBe(second.id)
  })
})

describe('renameFormation', () => {
  it('is one update with the name trimmed', () => {
    const save = newSave()
    const [formation] = withFormations(save, fourFourTwo)
    const edits = renameFormation(formation, '  Plan B ')
    expect(edits).toHaveLength(1)
    expect(tabs(apply(save, edits))).toEqual(['Plan B'])
  })
})

describe('moveFormation', () => {
  it('moves a tab one place left or right, renumbering only what changed', () => {
    const save = newSave()
    const [a, b, c] = withFormations(save, fourFourTwo, fourTwoThreeOne, holding)
    const right = moveFormation(save, a.id, 1)
    expect(right).toHaveLength(2)
    expect(tabs(apply(save, right))).toEqual(['4-2-3-1', '4-4-2', '4-3-3 (holding DM)'])
    expect(tabs(apply(save, moveFormation(save, c.id, -1)))).toEqual([
      '4-4-2',
      '4-3-3 (holding DM)',
      '4-2-3-1',
    ])
    expect(b.sort_order).toBe(1)
  })

  it('does nothing past either end', () => {
    const save = newSave()
    const [a, , c] = withFormations(save, fourFourTwo, fourTwoThreeOne, holding)
    expect(moveFormation(save, a.id, -1)).toEqual([])
    expect(moveFormation(save, c.id, 1)).toEqual([])
  })

  it('gives tied sort orders distinct places', () => {
    const save = newSave()
    const [a, b] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    b.sort_order = a.sort_order
    expect(tabs(apply(save, moveFormation(save, b.id, -1)))).toEqual(['4-2-3-1', '4-4-2'])
  })
})

describe('deleteFormation', () => {
  it('takes the formation with its positions and slots', () => {
    const save = newSave()
    const [a, b] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    save.clubs[0].active_formation_id = b.id
    const position = save.formation_positions.find((p) => p.formation_id === a.id)!
    save.depth_slots.push(
      ENTITY_SCHEMAS.depth_slot.parse({
        id: id(),
        formation_position_id: position.id,
        player_id: save.players[0].id,
        rank: 1,
      }),
    )
    const after = apply(save, deleteFormation(save, a.id))
    expect(tabs(after)).toEqual(['4-2-3-1'])
    expect(after.formation_positions.every((p) => p.formation_id === b.id)).toBe(true)
    expect(after.depth_slots).toEqual([])
    expect(activeOf(after)).toBe(b.id)
  })

  it('makes the first remaining tab active when the active one goes', () => {
    const save = newSave()
    const [a, b, c] = withFormations(save, fourFourTwo, fourTwoThreeOne, holding)
    save.clubs[0].active_formation_id = b.id
    expect(activeOf(apply(save, deleteFormation(save, b.id)))).toBe(a.id)
    save.clubs[0].active_formation_id = a.id
    expect(activeOf(apply(save, deleteFormation(save, a.id)))).toBe(b.id)
    expect(c).toBeDefined()
  })

  it('leaves no formation active after the last one goes', () => {
    const save = newSave()
    const [only] = withFormations(save, fourFourTwo)
    save.clubs[0].active_formation_id = only.id
    const after = apply(save, deleteFormation(save, only.id))
    expect(tabs(after)).toEqual([])
    expect(activeOf(after)).toBeNull()
  })
})

describe('playersOnChart and whoLeavesTheChart', () => {
  it('names each player on the formation once, in chart order', () => {
    const save = newSave()
    const [a, b] = withFormations(save, fourFourTwo, fourTwoThreeOne)
    const third = player(save.clubs[0].id, 'Cal Carter')
    save.players.push(third)
    const [alan, bob] = save.players
    const at = (formation: Formation, slot: string) =>
      save.formation_positions.find((p) => p.formation_id === formation.id && p.slot_code === slot)!
    const fill = (formation: Formation, slot: string, playerId: string, rank: number) =>
      save.depth_slots.push(
        ENTITY_SCHEMAS.depth_slot.parse({
          id: id(),
          formation_position_id: at(formation, slot).id,
          player_id: playerId,
          rank,
        }),
      )
    fill(a, 'STL', third.id, 1)
    fill(a, 'GK', bob.id, 2)
    fill(a, 'GK', alan.id, 1)
    fill(a, 'STR', bob.id, 1)
    fill(b, 'GK', third.id, 1)

    expect(playersOnChart(save, a.id)).toEqual(['Alan Able', 'Bob Baker', 'Cal Carter'])
    expect(whoLeavesTheChart(save, a.id)).toBe(
      'Alan Able, Bob Baker and Cal Carter leave the chart, and stay in the squad.',
    )
    expect(whoLeavesTheChart(save, b.id)).toBe(
      'Cal Carter leaves the chart, and stays in the squad.',
    )
    expect(playersOnChart(save, id())).toEqual([])
    expect(whoLeavesTheChart(save, id())).toBe('Nobody is on its chart.')
  })
})
