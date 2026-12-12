import { describe, expect, it } from 'vite-plus/test'
import {
  abilitySpoken,
  isNatural,
  playerOptions,
  seatsOf,
  slotOf,
  slotOptions,
  squadRowName,
} from '#lib/depth-chart/pickers.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Jakub Kiwior', ['DC', 'DL']],
  ['William Saliba', ['DC']],
  ['Bukayo Saka', ['AMR']],
  ['Gabriel', ['DCL']],
])
const { formationId, at, idOf } = squad
const [kiwior, saliba, saka, gabriel] = [
  'Jakub Kiwior',
  'William Saliba',
  'Bukayo Saka',
  'Gabriel',
].map(idOf)
const DCL = at('DCL').id
const DCR = at('DCR').id

describe('isNatural', () => {
  it('counts a side slot as its base, both ways', () => {
    expect(isNatural(['DC'], 'DCL')).toBe(true)
    expect(isNatural(['DCL'], 'DCR')).toBe(true)
    expect(isNatural(['AMR'], 'DCL')).toBe(false)
  })
})

describe('seatsOf', () => {
  it('names where a player sits, in chart order', () => {
    const save = slotted(slotted(squad.save, DCR, [kiwior]), DCL, [saliba, kiwior])
    expect(seatsOf(save, formationId, kiwior)).toEqual(['DCL #2', 'DCR #1'])
    expect(seatsOf(save, formationId, saka)).toEqual([])
  })
})

describe('playerOptions: Who plays DCL #n?', () => {
  it('ranks natural and unassigned, natural elsewhere, then everyone else, out of position marked', () => {
    const save = slotted(squad.save, DCR, [saliba])
    expect(playerOptions(save, formationId, DCL)).toEqual([
      { key: kiwior, label: 'Jakub Kiwior', detail: 'unassigned' },
      { key: gabriel, label: 'Gabriel', detail: 'unassigned' },
      { key: saliba, label: 'William Saliba', detail: 'DCR #1' },
      { key: saka, label: 'Bukayo Saka', detail: 'out of position · unassigned' },
    ])
  })
})

describe('slotOptions: Place <name> at…', () => {
  it('offers every slot a placement can land on, natural first, each saying what it does', () => {
    const save = slotted(squad.save, DCL, [saliba, gabriel])
    const options = slotOptions(save, formationId, kiwior)
    expect(options.slice(0, 4)).toEqual([
      { key: `${at('DL').id}#1`, label: 'DL #1', detail: 'empty' },
      {
        key: `${DCL}#1`,
        label: 'DCL #1',
        detail: 'inserts before William Saliba; Gabriel falls off',
      },
      { key: `${DCL}#2`, label: 'DCL #2', detail: 'inserts before Gabriel; Gabriel falls off' },
      { key: `${DCR}#1`, label: 'DCR #1', detail: 'empty' },
    ])
    expect(options.find((o) => o.label === 'ST #1')!.detail).toBe('out of position · empty')
    expect(options.some((o) => o.label === 'ST #2')).toBe(false)
  })

  it('inserts without anyone falling off while the position has room', () => {
    const save = slotted(squad.save, DCL, [saliba])
    expect(slotOptions(save, formationId, kiwior)[1].detail).toBe('inserts before William Saliba')
  })

  it('offers a player’s own position as a reorder', () => {
    const save = slotted(squad.save, DCL, [saliba, kiwior])
    const options = slotOptions(save, formationId, kiwior).filter((o) => o.label.startsWith('DCL'))
    expect(options.map((o) => o.detail)).toEqual(['moves them from #2', 'already here'])
  })
})

describe('slotOf', () => {
  it('reads a slot option’s key back', () => {
    expect(slotOf(`${DCL}#2`)).toEqual({ positionId: DCL, rank: 2 })
  })
})

describe('names', () => {
  it('reads ability as a cell says it', () => {
    expect(abilitySpoken(4, 'first_team')).toBe('4 first team')
    expect(abilitySpoken(3.5, 'youth')).toBe('3.5 youth')
  })

  it('names a squad row by where the player sits', () => {
    expect(squadRowName('Jakub Kiwior', ['DCL #2'])).toBe('Jakub Kiwior, DCL #2')
    expect(squadRowName('Jakub Kiwior', [])).toBe('Jakub Kiwior, unassigned')
  })
})
