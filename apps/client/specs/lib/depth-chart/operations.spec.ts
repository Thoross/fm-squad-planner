import { describe, expect, it } from 'vite-plus/test'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import {
  addAsNext,
  changeDepth,
  chartOf,
  place,
  takeOutOfSlot,
  reorder,
  setRole,
  roleKey,
  roleNameOf,
} from '#lib/depth-chart/operations.ts'
import { inPosition } from '#lib/depth-chart/place.ts'
import { applyEdits, checkEdits, type Edit } from '#lib/save/write-queue.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Kai Havertz', ['AMC']],
  ['Ethan Nwaneri', ['AMC', 'AMR']],
  ['Bukayo Saka', ['AMR'], { best_role: 'winger' }],
  ['Gabriel Jesus', ['ST']],
  ['Martin Ødegaard', ['AMC']],
])
const { formationId, at, idOf } = squad
const [kai, ethan, saka, jesus, martin] = [
  'Kai Havertz',
  'Ethan Nwaneri',
  'Bukayo Saka',
  'Gabriel Jesus',
  'Martin Ødegaard',
].map(idOf)
const AMC = at('AMC').id
const AMR = at('AMR').id
const ST = at('ST').id

/** The save after an action's edits, checked as the active save checks them. */
function after(save: SaveBundle, edits: readonly Edit[]): SaveBundle {
  expect(checkEdits(save, edits)).toEqual([])
  return applyEdits(save, edits)
}

const order = (save: SaveBundle, positionId: string) =>
  inPosition(chartOf(save, formationId), positionId).map((s) => s.player_id)

describe('place', () => {
  it('places a player on an empty slot', () => {
    const { edits, announcement } = place(squad.save, formationId, ST, jesus, 1)
    expect(order(after(squad.save, edits), ST)).toEqual([jesus])
    expect(announcement).toBe('Gabriel Jesus placed at ST #1.')
  })

  it('inserts, and says who moved down', () => {
    const save = slotted(squad.save, AMC, [kai])
    const { edits, announcement } = place(save, formationId, AMC, martin, 1)
    expect(order(after(save, edits), AMC)).toEqual([martin, kai])
    expect(announcement).toBe('Martin Ødegaard placed at AMC #1. Kai Havertz moved down one.')
  })

  it('says “and below” when several moved, and names who fell off', () => {
    const save = slotted(squad.save, AMC, [kai, ethan])
    const { edits, announcement } = place(save, formationId, AMC, martin, 1)
    expect(order(after(save, edits), AMC)).toEqual([martin, kai])
    expect(announcement).toBe(
      'Martin Ødegaard placed at AMC #1. Kai Havertz moved down one. Ethan Nwaneri fell off the bottom of AMC — still in the squad.',
    )
    expect(after(save, edits).players).toHaveLength(5)
  })

  it('says “and below” for several moved down', () => {
    const save = applyEdits(
      slotted(squad.save, AMC, [kai, ethan]),
      changeDepth(slotted(squad.save, AMC, [kai, ethan]), formationId, AMC, 3).edits,
    )
    const { announcement } = place(save, formationId, AMC, martin, 1)
    expect(announcement).toBe(
      'Martin Ødegaard placed at AMC #1. Kai Havertz and below moved down one.',
    )
  })

  it('reorders a player already in the position, and says so', () => {
    const save = slotted(squad.save, AMR, [ethan, saka])
    const { edits, announcement } = place(save, formationId, AMR, saka, 1)
    expect(order(after(save, edits), AMR)).toEqual([saka, ethan])
    expect(announcement).toBe(
      'Bukayo Saka was already in AMR, so this reorders them. Bukayo Saka now AMR #1, Ethan Nwaneri #2.',
    )
  })

  it('says a player placed on their own slot was already there', () => {
    const save = slotted(squad.save, AMR, [saka])
    const { edits, announcement } = place(save, formationId, AMR, saka, 1)
    expect(edits).toEqual([])
    expect(announcement).toBe('Bukayo Saka was already at AMR #1.')
  })

  it('copies a player into a second position, keeping the first', () => {
    const save = slotted(squad.save, AMC, [ethan])
    const next = after(save, place(save, formationId, AMR, ethan, 1).edits)
    expect(order(next, AMC)).toEqual([ethan])
    expect(order(next, AMR)).toEqual([ethan])
  })

  it('creates the new slot under a fresh id', () => {
    const { edits } = place(squad.save, formationId, ST, jesus, 1, () => 'minted')
    expect(edits).toEqual([
      {
        op: 'create',
        entity: 'depth_slot',
        row: { id: 'minted', formation_position_id: ST, player_id: jesus, rank: 1 },
      },
    ])
  })

  it('pre-fills the in-possession role from the best role, when the position has none', () => {
    const { edits } = place(squad.save, formationId, AMR, saka, 1)
    const next = after(squad.save, edits)
    expect(next.formation_positions.find((fp) => fp.id === AMR)!.in_possession_role).toBe('Winger')
  })

  it('leaves a set role, and a best role the group does not have', () => {
    const withRole = after(
      squad.save,
      setRole(squad.save, AMR, 'in_possession_role', 'Winger::Inside Forward'),
    )
    const kept = after(withRole, place(withRole, formationId, AMR, saka, 1).edits)
    expect(kept.formation_positions.find((fp) => fp.id === AMR)!.in_possession_role).toBe(
      'Inside Forward',
    )
    const none = after(squad.save, place(squad.save, formationId, ST, saka, 1).edits)
    expect(none.formation_positions.find((fp) => fp.id === ST)!.in_possession_role).toBeNull()
    const noBest = after(squad.save, place(squad.save, formationId, ST, jesus, 1).edits)
    expect(noBest.formation_positions.find((fp) => fp.id === ST)!.in_possession_role).toBeNull()
  })
})

describe('roles', () => {
  it('read a role’s name from its key, or a bare name as it is', () => {
    expect(roleNameOf(roleKey('Winger', 'Inside Forward'))).toBe('Inside Forward')
    expect(roleNameOf('Inside Forward')).toBe('Inside Forward')
  })

  it('are pre-filled only by the first choice, not a backup placed below', () => {
    const save = slotted(squad.save, AMR, [ethan])
    const next = after(save, place(save, formationId, AMR, saka, 2).edits)
    expect(next.formation_positions.find((fp) => fp.id === AMR)!.in_possession_role).toBeNull()
  })
})

describe('takeOutOfSlot', () => {
  it('takes a player out and closes the gap, leaving them in the squad', () => {
    const save = slotted(squad.save, AMC, [kai, ethan])
    const { edits, announcement } = takeOutOfSlot(save, formationId, AMC, kai)
    const next = after(save, edits)
    expect(order(next, AMC)).toEqual([ethan])
    expect(next.players.map((p) => p.id)).toContain(kai)
    expect(announcement).toBe(
      'Kai Havertz taken out of AMC #1. Ethan Nwaneri moved up one. Now unassigned — still in the squad.',
    )
  })

  it('says where a player still sits in the formation', () => {
    const save = slotted(slotted(squad.save, AMC, [ethan]), AMR, [ethan])
    expect(takeOutOfSlot(save, formationId, AMC, ethan).announcement).toBe(
      'Ethan Nwaneri taken out of AMC #1. Still at AMR #1.',
    )
  })

  it('does nothing for a player not there', () => {
    expect(takeOutOfSlot(squad.save, formationId, AMC, kai)).toEqual({
      edits: [],
      announcement: '',
    })
  })

  it('never writes a delete of a player', () => {
    const save = slotted(squad.save, AMC, [kai])
    const { edits } = takeOutOfSlot(save, formationId, AMC, kai)
    expect(edits.every((e) => e.entity !== 'player')).toBe(true)
  })
})

describe('reorder', () => {
  it('moves a player one rank, naming both who moved', () => {
    const save = slotted(squad.save, AMR, [ethan, saka])
    const { edits, announcement } = reorder(save, formationId, AMR, saka, -1)
    expect(order(after(save, edits), AMR)).toEqual([saka, ethan])
    expect(announcement).toBe('Bukayo Saka now AMR #1, Ethan Nwaneri #2.')
  })

  it('does nothing at the end of the position', () => {
    const save = slotted(squad.save, AMR, [ethan, saka])
    expect(reorder(save, formationId, AMR, ethan, -1)).toEqual({ edits: [], announcement: '' })
  })
})

describe('addAsNext', () => {
  it('fills the first empty rank', () => {
    const save = slotted(squad.save, AMC, [kai])
    const { edits, announcement } = addAsNext(save, formationId, AMC, martin)
    expect(order(after(save, edits), AMC)).toEqual([kai, martin])
    expect(announcement).toBe('Martin Ødegaard placed at AMC #2.')
  })

  it('adds a rank when every one is full, so nobody falls off', () => {
    const save = slotted(squad.save, AMC, [kai, ethan])
    const { edits, announcement } = addAsNext(save, formationId, AMC, martin)
    const added = after(save, edits)
    expect(order(added, AMC)).toEqual([kai, ethan, martin])
    expect(added.formation_positions.find((fp) => fp.id === AMC)!.depth).toBe(3)
    expect(announcement).toBe('Martin Ødegaard placed at AMC #3.')
  })
})

describe('changeDepth', () => {
  it('raises a position’s depth', () => {
    const { edits, announcement } = changeDepth(squad.save, formationId, AMC, 3)
    expect(after(squad.save, edits).formation_positions.find((fp) => fp.id === AMC)!.depth).toBe(3)
    expect(announcement).toBe('AMC now has 3 slots.')
  })

  it('lowering it drops the players past it off, still in the squad', () => {
    const save = slotted(squad.save, AMC, [kai, ethan])
    const { edits, announcement } = changeDepth(save, formationId, AMC, 1)
    expect(order(after(save, edits), AMC)).toEqual([kai])
    expect(announcement).toBe(
      'AMC now has 1 slot. Ethan Nwaneri fell off the bottom of AMC — still in the squad.',
    )
  })
})

describe('setRole', () => {
  it('stores the role’s name from its `<group>::<name>` key, and clears it', () => {
    const set = after(
      squad.save,
      setRole(squad.save, AMR, 'out_of_possession_role', 'Winger::Tracking Winger'),
    )
    expect(set.formation_positions.find((fp) => fp.id === AMR)!.out_of_possession_role).toBe(
      'Tracking Winger',
    )
    const cleared = after(set, setRole(set, AMR, 'out_of_possession_role', null))
    expect(
      cleared.formation_positions.find((fp) => fp.id === AMR)!.out_of_possession_role,
    ).toBeNull()
  })
})
