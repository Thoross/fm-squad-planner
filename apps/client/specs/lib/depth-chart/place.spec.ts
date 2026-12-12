import { describe, expect, it } from 'vite-plus/test'
import {
  MAX_DEPTH,
  inPosition,
  nudge,
  placeAt,
  setDepth,
  takeOut,
  type Chart,
} from '#lib/depth-chart/place.ts'

/** A chart with one position per entry, each filled with the players listed, rank 1 first. */
function chart(positions: Record<string, { depth?: number; players?: string[] }>): Chart {
  return {
    positions: Object.entries(positions).map(([id, p]) => ({ id, depth: p.depth ?? 3 })),
    slots: Object.entries(positions).flatMap(([id, p]) =>
      (p.players ?? []).map((player_id, index) => ({
        id: `${id}-${player_id}`,
        formation_position_id: id,
        player_id,
        rank: index + 1,
      })),
    ),
  }
}

const names = (c: Chart, position: string) => inPosition(c, position).map((s) => s.player_id)

describe('placeAt', () => {
  it('places a player on an empty position at rank 1', () => {
    const result = placeAt(chart({ DC: {} }), 'DC', 'saka', 1)
    expect(names(result.chart, 'DC')).toEqual(['saka'])
    expect(result).toMatchObject({ rank: 1, reordered: false, fellOff: null, grew: false })
    expect(result.moved).toEqual([{ player_id: 'saka', from: null, to: 1 }])
  })

  it('closes a gap: a rank past the filled ones lands just after them', () => {
    const result = placeAt(chart({ DC: { depth: 4, players: ['a'] } }), 'DC', 'b', 4)
    expect(result.rank).toBe(2)
    expect(names(result.chart, 'DC')).toEqual(['a', 'b'])
  })

  it('inserts on a filled slot, and the occupant and everyone below move down one', () => {
    const result = placeAt(chart({ DC: { players: ['a', 'b'] } }), 'DC', 'x', 1)
    expect(names(result.chart, 'DC')).toEqual(['x', 'a', 'b'])
    expect(result.moved).toEqual([
      { player_id: 'x', from: null, to: 1 },
      { player_id: 'a', from: 1, to: 2 },
      { player_id: 'b', from: 2, to: 3 },
    ])
  })

  it('keeps the slot ids of players who stay, and gives the new slot none', () => {
    const result = placeAt(chart({ DC: { players: ['a'] } }), 'DC', 'x', 1)
    expect(inPosition(result.chart, 'DC').map((s) => s.id)).toEqual([undefined, 'DC-a'])
  })

  it('falls the last player off the bottom of a full position, still in the squad', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a', 'b'] } }), 'DC', 'x', 2)
    expect(names(result.chart, 'DC')).toEqual(['a', 'x'])
    expect(result.fellOff).toBe('b')
    expect(result.moved).toEqual([
      { player_id: 'x', from: null, to: 2 },
      { player_id: 'b', from: 2, to: null },
    ])
  })

  it('never places past the configured depth with fall_off', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a', 'b'] } }), 'DC', 'x', 9)
    expect(result.rank).toBe(2)
    expect(result.fellOff).toBe('b')
  })

  it('grows a full position instead, on import', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a', 'b'] } }), 'DC', 'x', 1, {
      onFull: 'grow',
    })
    expect(names(result.chart, 'DC')).toEqual(['x', 'a', 'b'])
    expect(result.grew).toBe(true)
    expect(result.fellOff).toBeNull()
    expect(result.chart.positions[0].depth).toBe(3)
  })

  it('grows to take a rank past the depth', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a', 'b'] } }), 'DC', 'x', 5, {
      onFull: 'grow',
    })
    expect(result.rank).toBe(3)
    expect(result.chart.positions[0].depth).toBe(3)
  })

  it('does not grow a position with room', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a'] } }), 'DC', 'x', 1, {
      onFull: 'grow',
    })
    expect(result.grew).toBe(false)
    expect(result.chart.positions[0].depth).toBe(2)
  })

  it('reorders a player already in the position, never duplicating them', () => {
    const result = placeAt(chart({ DC: { players: ['a', 'b', 'c'] } }), 'DC', 'c', 1)
    expect(names(result.chart, 'DC')).toEqual(['c', 'a', 'b'])
    expect(result.reordered).toBe(true)
    expect(result.fellOff).toBeNull()
    expect(inPosition(result.chart, 'DC')[0].id).toBe('DC-c')
    expect(result.moved).toEqual([
      { player_id: 'c', from: 3, to: 1 },
      { player_id: 'a', from: 1, to: 2 },
      { player_id: 'b', from: 2, to: 3 },
    ])
  })

  it('reorders a full position without anyone falling off', () => {
    const result = placeAt(chart({ DC: { depth: 2, players: ['a', 'b'] } }), 'DC', 'a', 5)
    expect(names(result.chart, 'DC')).toEqual(['b', 'a'])
    expect(result.rank).toBe(2)
    expect(result.fellOff).toBeNull()
  })

  it('keeps the player’s slots at other positions: placing elsewhere copies them', () => {
    const result = placeAt(chart({ DC: { players: ['a'] }, DM: {} }), 'DM', 'a', 1)
    expect(names(result.chart, 'DC')).toEqual(['a'])
    expect(names(result.chart, 'DM')).toEqual(['a'])
  })

  it('refuses a position the chart does not have', () => {
    expect(() => placeAt(chart({}), 'DC', 'a', 1)).toThrow(/DC/)
  })

  it('treats a rank below 1 as 1', () => {
    const result = placeAt(chart({ DC: { players: ['a'] } }), 'DC', 'x', 0)
    expect(names(result.chart, 'DC')).toEqual(['x', 'a'])
  })
})

describe('takeOut', () => {
  it('takes a player out, and everyone below moves up one', () => {
    const result = takeOut(chart({ DC: { players: ['a', 'b', 'c'] } }), 'DC', 'a')
    expect(names(result.chart, 'DC')).toEqual(['b', 'c'])
    expect(result.moved).toEqual([
      { player_id: 'a', from: 1, to: null },
      { player_id: 'b', from: 2, to: 1 },
      { player_id: 'c', from: 3, to: 2 },
    ])
  })

  it('changes nothing for a player not in the position', () => {
    const before = chart({ DC: { players: ['a'] } })
    const result = takeOut(before, 'DC', 'z')
    expect(result.chart).toBe(before)
    expect(result.moved).toEqual([])
  })
})

describe('nudge', () => {
  it('moves a player one rank up, swapping with the one above', () => {
    const result = nudge(chart({ DC: { players: ['a', 'b'] } }), 'DC', 'b', -1)
    expect(names(result.chart, 'DC')).toEqual(['b', 'a'])
    expect(result.moved).toEqual([
      { player_id: 'b', from: 2, to: 1 },
      { player_id: 'a', from: 1, to: 2 },
    ])
  })

  it('moves a player one rank down', () => {
    const result = nudge(chart({ DC: { players: ['a', 'b'] } }), 'DC', 'a', 1)
    expect(names(result.chart, 'DC')).toEqual(['b', 'a'])
  })

  it('stays put at either end, or for a player not there', () => {
    const before = chart({ DC: { players: ['a', 'b'] } })
    expect(nudge(before, 'DC', 'a', -1).chart).toBe(before)
    expect(nudge(before, 'DC', 'b', 1).chart).toBe(before)
    expect(nudge(before, 'DC', 'z', 1).moved).toEqual([])
  })
})

describe('setDepth', () => {
  it('lowering the depth below the filled ranks falls the extra players off', () => {
    const result = setDepth(chart({ DC: { depth: 3, players: ['a', 'b', 'c'] } }), 'DC', 1)
    expect(names(result.chart, 'DC')).toEqual(['a'])
    expect(result.chart.positions[0].depth).toBe(1)
    expect(result.moved).toEqual([
      { player_id: 'b', from: 2, to: null },
      { player_id: 'c', from: 3, to: null },
    ])
  })

  it('raising it moves nobody', () => {
    const result = setDepth(chart({ DC: { depth: 2, players: ['a'] } }), 'DC', 4)
    expect(result.chart.positions[0].depth).toBe(4)
    expect(result.moved).toEqual([])
  })

  it('keeps the depth from 1 to 10, the package’s bounds', () => {
    expect(setDepth(chart({ DC: {} }), 'DC', 0).chart.positions[0].depth).toBe(1)
    expect(setDepth(chart({ DC: {} }), 'DC', MAX_DEPTH + 1).chart.positions[0].depth).toBe(10)
  })
})
