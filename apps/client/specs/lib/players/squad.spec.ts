import { describe, expect, it } from 'vite-plus/test'
import { checkEdits } from '#lib/save/write-queue.ts'
import { deletePlayer, depthSlotsOf, squadOf } from '#lib/players/squad.ts'
import { fullSave } from '../storage/testing/fixtures'
import { id, player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

describe('a squad', () => {
  it("is the club's players, each with their own positions", () => {
    const save = newSave()
    const clubId = save.clubs[0]!.id
    const [alan, bob] = save.players
    const elsewhere = player(crypto.randomUUID(), 'At Another Club')
    const squad = squadOf(
      {
        ...save,
        players: [...save.players, elsewhere],
        player_positions: [
          { player_id: alan!.id, slot_code: 'DC' },
          { player_id: elsewhere.id, slot_code: 'GK' },
          { player_id: alan!.id, slot_code: 'DCR' },
        ],
      },
      clubId,
    )
    expect(squad.map((m) => [m.player.name, m.positions])).toEqual([
      ['Alan Able', ['DC', 'DCR']],
      [bob!.name, []],
    ])
  })
})

/** The full fixture, with a second formation where Dani also plays. */
function twoFormations() {
  const save = fullSave()
  const [first] = save.formations
  const dani = save.players.find((p) => p.name === 'Dani Centre')!
  const gary = save.players.find((p) => p.name === 'Gary Keeper')!
  const second = { ...first!, id: id(), name: '3-5-2', sort_order: 1 }
  const positions = [
    {
      ...save.formation_positions[0]!,
      id: id(),
      formation_id: second.id,
      slot_code: 'DCL',
      sort_order: 1,
    },
    {
      ...save.formation_positions[0]!,
      id: id(),
      formation_id: second.id,
      slot_code: 'DC',
      sort_order: 0,
    },
  ]
  return {
    save: {
      ...save,
      // Listed out of order: the confirm follows tab and row order, not the save's.
      formations: [second, ...save.formations],
      formation_positions: [...positions, ...save.formation_positions],
      depth_slots: [
        ...save.depth_slots,
        { id: id(), formation_position_id: positions[0]!.id, player_id: dani.id, rank: 1 },
        { id: id(), formation_position_id: positions[0]!.id, player_id: gary.id, rank: 2 },
        { id: id(), formation_position_id: positions[1]!.id, player_id: gary.id, rank: 1 },
        { id: id(), formation_position_id: positions[1]!.id, player_id: dani.id, rank: 2 },
      ],
    },
    dani,
  }
}

describe('the depth slots a player occupies', () => {
  it('are named by formation, position and rank, in tab and row order', () => {
    const { save, dani } = twoFormations()
    expect(depthSlotsOf(save, dani.id).map((slot) => slot.label)).toEqual([
      '4-4-2 DCR #1',
      '3-5-2 DC #2',
      '3-5-2 DCL #1',
    ])
  })

  it('are none for a player in no formation', () => {
    const save = fullSave()
    const yuto = save.players.find((p) => p.name === 'Yuto Prospect')!
    expect(depthSlotsOf(save, yuto.id)).toEqual([])
  })
})

describe('deleting a player', () => {
  it('deletes their depth slots in the same action, then the player', () => {
    const { save, dani } = twoFormations()
    const slots = depthSlotsOf(save, dani.id).map((slot) => slot.id)
    const edits = deletePlayer(save, dani.id)
    expect(edits.filter((edit) => edit.op === 'delete')).toEqual([
      ...slots.map((slotId) => ({ op: 'delete', entity: 'depth_slot', id: slotId })),
      { op: 'delete', entity: 'player', id: dani.id },
    ])
    expect(edits.at(-1)).toEqual({ op: 'delete', entity: 'player', id: dani.id })
  })

  it('pulls the players ranked below them up, so ranks keep no gaps', () => {
    const { save, dani } = twoFormations()
    const behind = save.depth_slots.find((slot) => slot.player_id !== dani.id && slot.rank === 2)!
    expect(deletePlayer(save, dani.id).filter((edit) => edit.op === 'update')).toEqual([
      { op: 'update', entity: 'depth_slot', row: { ...behind, rank: 1 } },
    ])
  })

  it('is a valid action for a player in no depth slot, and for one in a slot', () => {
    const save = fullSave()
    const dani = save.players.find((p) => p.name === 'Dani Centre')!
    const yuto = save.players.find((p) => p.name === 'Yuto Prospect')!
    expect(deletePlayer(save, yuto.id)).toEqual([{ op: 'delete', entity: 'player', id: yuto.id }])
    expect(checkEdits(save, deletePlayer(save, yuto.id))).toEqual([])
    expect(checkEdits(save, deletePlayer(save, dani.id))).toEqual([])
  })
})
