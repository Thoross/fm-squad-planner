import { describe, expect, it } from 'vite-plus/test'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { namesakeWarning } from '#lib/players/namesakes.ts'
import { player } from '#specs/fixtures/utils.ts'

const member = (name: string, age: number | null, ...positions: SlotCode[]) => ({
  player: { ...player(crypto.randomUUID(), name), age },
  positions,
})

describe('namesakeWarning', () => {
  it('says who has the name, with their age and positions', () => {
    expect(namesakeWarning([member('Alan Able', 24, 'DC')], 'Alan Able')).toBe(
      'Alan Able (24, D (C)) is already in the squad. You can still add another player with this name.',
    )
  })

  it('ignores case, accents and extra spaces', () => {
    const squad = [member('Martin Ødegaard', 27, 'AMC')]
    expect(namesakeWarning(squad, '  martin   ODEGAARD ')).toContain('Martin Ødegaard (27, AM (C))')
  })

  it('says nothing for a partial, similar or blank name', () => {
    const squad = [member('Alan Able', 24, 'DC')]
    for (const name of ['Alan', 'Alan Ablet', 'A. Able', '', '  ']) {
      expect(namesakeWarning(squad, name)).toBe('')
    }
  })

  it('covers every player with the name', () => {
    const squad = [
      member('Alan Able', 24, 'DC'),
      member('Bob Baker', 30, 'GK'),
      member('Alan Ablé', 17, 'ST'),
      member('alan able', 31, 'GK'),
    ]
    expect(namesakeWarning(squad, 'Alan Able')).toBe(
      'Alan Able (24, D (C)), Alan Ablé (17, ST (C)) and alan able (31, GK) are already in the squad. You can still add another player with this name.',
    )
  })

  it('leaves out an age or positions the squad doesn’t have', () => {
    const says = (age: number | null, ...positions: SlotCode[]) =>
      namesakeWarning([member('Alan Able', age, ...positions)], 'Alan Able')
    expect(says(null, 'DC')).toMatch(/^Alan Able \(D \(C\)\) is already/)
    expect(says(24)).toMatch(/^Alan Able \(24\) is already/)
    expect(says(null)).toMatch(/^Alan Able is already/)
  })
})
