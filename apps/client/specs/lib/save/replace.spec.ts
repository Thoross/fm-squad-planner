import { describe, expect, it } from 'vite-plus/test'
import { summaryOf, whatWillBeLost } from '#lib/save/replace.ts'
import { row } from './testing/rows'
import { fullSave } from '../storage/testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { player } from '#specs/fixtures/utils.ts'

describe('whatWillBeLost', () => {
  it('names the manager, the club, and what the save holds', () => {
    expect(whatWillBeLost(newSave())).toBe(
      'Test Manager’s save at Test United, with 2 players and no formations',
    )
  })

  it('leads with a save name that is not the manager’s (ADR 0031 §3)', () => {
    const save = newSave()
    save.save.name = 'Road to Europe'

    expect(whatWillBeLost(save)).toBe(
      '“Road to Europe”, Test Manager’s save at Test United, with 2 players and no formations',
    )
  })

  it('counts one of a kind in the singular', () => {
    const save = fullSave()
    save.players = save.players.slice(0, 1)

    expect(whatWillBeLost(save)).toMatch(/with 1 player and 1 formation$/)
  })

  it('names every club of a journeyman save', () => {
    const save = newSave()
    const second = { ...save.clubs[0], id: crypto.randomUUID(), name: 'Leyton Orient' }
    save.clubs.push(second)
    save.players.push(player(second.id))

    expect(whatWillBeLost(save)).toBe(
      'Test Manager’s save at Test United and Leyton Orient, with 3 players and no formations',
    )
  })
})

describe('summaryOf', () => {
  it('names a save from its row, before it has loaded', () => {
    expect(summaryOf(row())).toBe('“Road to Europe”, Sam Okafor’s save at Norwich, 2027/28')
    expect(summaryOf(row({ name: 'Sam Okafor', club_name: null, season_label: null }))).toBe(
      'Sam Okafor’s save',
    )
  })
})
