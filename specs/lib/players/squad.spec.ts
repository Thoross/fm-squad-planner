import { describe, expect, it } from 'vitest'
import { squadOf } from '#lib/players/squad.ts'
import { newSave, player } from '../storage/testing/fixtures'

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
