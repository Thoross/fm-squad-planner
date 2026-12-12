import { describe, expect, it } from 'vite-plus/test'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { bandOf, groupByBand } from '#lib/players/squad-groups.ts'
import type { SquadMember } from '#lib/players/squad.ts'
import { player } from '#specs/fixtures/utils.ts'

const member = (name: string, positions: SlotCode[], best: string | null = null): SquadMember => ({
  player: { ...player(crypto.randomUUID(), name), best_position: best },
  positions,
  nation: null,
})

describe('a player’s band', () => {
  it('follows the best position, else the first, else none', () => {
    expect(bandOf(member('Wing-back', ['WBR', 'MR'], 'MR'))).toBe('midfield')
    expect(bandOf(member('Keeper', ['GK']))).toBe('keeper')
    expect(bandOf(member('Striker', ['STL', 'AMC']))).toBe('attack')
    expect(bandOf(member('Nowhere', []))).toBe('none')
  })
})

describe('grouping by band', () => {
  it('runs keeper to attack, then the unplaced, keeping order and dropping empty bands', () => {
    const squad = [
      member('Striker', ['ST']),
      member('Nowhere', []),
      member('Keeper', ['GK']),
      member('Second Striker', ['ST']),
    ]
    expect(groupByBand(squad).map((g) => [g.band, g.members.map((m) => m.player.name)])).toEqual([
      ['keeper', ['Keeper']],
      ['attack', ['Striker', 'Second Striker']],
      ['none', ['Nowhere']],
    ])
  })
})
