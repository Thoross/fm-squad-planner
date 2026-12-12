// What a drop on the depth chart does (ADR 0007 §§2–3): every drop goes
// through `placeAt` or a take-out, so a drag and the keyboard path agree.
import { describe, expect, it } from 'vite-plus/test'
import { dropAction, dropKey, parseDrag, parseDrop, dragKey } from '#lib/depth-chart/drop.ts'
import { chartSave, slotted } from './testing/chart-save'
import { applyEdits } from '#lib/save/write-queue.ts'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'

const squad = chartSave([
  ['Kai Havertz', ['AMC']],
  ['Ethan Nwaneri', ['AMR']],
  ['Bukayo Saka', ['AMR']],
  ['Martin Odegaard', ['AMC']],
])
const { formationId, at, idOf } = squad
const AMC = at('AMC').id
const AMR = at('AMR').id
const save = slotted(slotted(squad.save, AMC, [idOf('Kai Havertz'), idOf('Ethan Nwaneri')]), AMR, [
  idOf('Bukayo Saka'),
])

/** Who sits in a position after the drop, rank 1 first. */
function namesAt(after: SaveBundle, positionId: string) {
  return after.depth_slots
    .filter((s) => s.formation_position_id === positionId)
    .sort((a, b) => a.rank - b.rank)
    .map((s) => after.players.find((p) => p.id === s.player_id)!.name)
}

function drop(source: string, target: string) {
  const action = dropAction(save, formationId, parseDrag(source)!, parseDrop(target)!)!
  return { ...action, after: applyEdits(save, action.edits) }
}

describe('the drag and drop keys', () => {
  it('round-trips a slot, a squad row, a slot target and the squad list', () => {
    expect(parseDrag(dragKey({ kind: 'slot', positionId: 'p', playerId: 'x' }))).toEqual({
      kind: 'slot',
      positionId: 'p',
      playerId: 'x',
    })
    expect(parseDrag(dragKey({ kind: 'player', playerId: 'x' }))).toEqual({
      kind: 'player',
      playerId: 'x',
    })
    expect(parseDrop(dropKey({ kind: 'slot', positionId: 'p', rank: 2 }))).toEqual({
      kind: 'slot',
      positionId: 'p',
      rank: 2,
    })
    expect(parseDrop(dropKey({ kind: 'squad' }))).toEqual({ kind: 'squad' })
  })

  it('reads anything else as no source or target', () => {
    expect(parseDrag(undefined)).toBeNull()
    expect(parseDrag('nonsense')).toBeNull()
    expect(parseDrag('slot:p')).toBeNull()
    expect(parseDrag('player')).toBeNull()
    expect(parseDrop(undefined)).toBeNull()
    expect(parseDrop('slot:p:x')).toBeNull()
    expect(parseDrop('slot:p')).toBeNull()
    expect(parseDrop('nonsense')).toBeNull()
  })
})

describe('a drop', () => {
  it('places a squad row on an empty slot', () => {
    const result = drop(`player:${idOf('Martin Odegaard')}`, `slot:${AMR}:2`)
    expect(result.announcement).toBe('Martin Odegaard placed at AMR #2.')
    expect(namesAt(result.after, AMR)).toEqual(['Bukayo Saka', 'Martin Odegaard'])
  })

  it('inserts onto a filled slot, the last player of a full position falling off', () => {
    const result = drop(`player:${idOf('Martin Odegaard')}`, `slot:${AMC}:1`)
    expect(result.announcement).toBe(
      'Martin Odegaard placed at AMC #1. Kai Havertz moved down one. Ethan Nwaneri fell off the bottom of AMC — still in the squad.',
    )
    expect(namesAt(result.after, AMC)).toEqual(['Martin Odegaard', 'Kai Havertz'])
  })

  it('copies a slotted player dragged to another position, keeping the old slot', () => {
    const result = drop(`slot:${AMC}:${idOf('Ethan Nwaneri')}`, `slot:${AMR}:1`)
    expect(result.announcement).toBe('Ethan Nwaneri placed at AMR #1. Bukayo Saka moved down one.')
    expect(namesAt(result.after, AMR)).toEqual(['Ethan Nwaneri', 'Bukayo Saka'])
    expect(namesAt(result.after, AMC)).toEqual(['Kai Havertz', 'Ethan Nwaneri'])
  })

  it('reorders within a position', () => {
    const result = drop(`slot:${AMC}:${idOf('Ethan Nwaneri')}`, `slot:${AMC}:1`)
    expect(result.announcement).toBe(
      'Ethan Nwaneri was already in AMC, so this reorders them. Ethan Nwaneri now AMC #1, Kai Havertz #2.',
    )
    expect(namesAt(result.after, AMC)).toEqual(['Ethan Nwaneri', 'Kai Havertz'])
  })

  it('writes nothing for a slot dropped on itself, saying the player was already there', () => {
    const result = drop(`slot:${AMC}:${idOf('Kai Havertz')}`, `slot:${AMC}:1`)
    expect(result.edits).toEqual([])
    expect(result.announcement).toBe('Kai Havertz was already at AMC #1.')
  })

  it('takes a slotted player out on a drop on the squad list', () => {
    const result = drop(`slot:${AMC}:${idOf('Kai Havertz')}`, 'squad')
    expect(result.announcement).toBe(
      'Kai Havertz taken out of AMC #1. Ethan Nwaneri moved up one. Now unassigned — still in the squad.',
    )
    expect(namesAt(result.after, AMC)).toEqual(['Ethan Nwaneri'])
    expect(result.after.players).toHaveLength(4)
  })

  it('does nothing for a squad row dropped back on the squad list', () => {
    expect(
      dropAction(
        save,
        formationId,
        { kind: 'player', playerId: idOf('Kai Havertz') },
        {
          kind: 'squad',
        },
      ),
    ).toBeNull()
  })
})
