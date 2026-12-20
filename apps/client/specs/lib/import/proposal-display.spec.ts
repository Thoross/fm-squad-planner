// What a new player arrives with (Figma 47-2), and dates as FM writes them.
import { describe, expect, it } from 'vite-plus/test'
import { abilityRating, arrivesWith, valueText } from '#lib/import/propose.ts'
import { fileRows, raw } from './testing/club'

describe('arrivesWith', () => {
  it('lists both ratings as stars, the Starting XI slot, then each optional field given', () => {
    const [{ row }] = fileRows(
      raw('Callum Shirt', {
        age: 19,
        nationality: 'GB-WLS',
        best_position: 'ST',
        wage_amount: 13000,
        wage_period: 'per_annum',
        playing_time: 'breakthrough_prospect',
      }),
    )

    expect(arrivesWith(row!, 'GBP')).toEqual([
      {
        label: 'Current ability',
        text: '3 FT',
        rating: { kind: 'current_ability', stars: 3, scale: 'first_team' },
      },
      {
        label: 'Potential',
        text: '3–4',
        rating: { kind: 'potential_ability', floor: 3, ceiling: 4 },
      },
      { label: 'Best position', text: 'ST' },
      { label: 'Starting XI slot', text: 'Not in the starting eleven' },
      { label: 'Playing time', text: 'Breakthrough Prospect' },
      { label: 'Wage', text: '£13,000 p/a' },
    ])
  })

  it('names the slot a starter is picked at', () => {
    const [{ row }] = fileRows(raw('Keeper', { positions: ['GK'], selected_slot: 'GK' }))

    expect(arrivesWith(row!, 'GBP')[2]).toEqual({ label: 'Starting XI slot', text: 'GK' })
  })
})

describe('valueText', () => {
  it('writes a contract expiry as FM does', () => {
    expect(valueText('contract_expiry', '2027-05-31', 'GBP')).toBe('31/5/2027')
  })
})

describe('abilityRating', () => {
  it('draws current ability and potential as stars, and nothing else', () => {
    expect(
      abilityRating('current_ability', {
        current_ability_stars: 2,
        current_ability_scale: 'youth',
      }),
    ).toEqual({ kind: 'current_ability', stars: 2, scale: 'youth' })
    expect(abilityRating('potential', { floor: 2, ceiling: 4 })).toEqual({
      kind: 'potential_ability',
      floor: 2,
      ceiling: 4,
    })
    expect(abilityRating('age', 24)).toBeNull()
    expect(abilityRating('current_ability', null)).toBeNull()
  })
})
