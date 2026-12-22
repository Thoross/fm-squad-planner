/**
 * Group A — one record is enough.
 *
 * Each case is a rule client ADR 0001 lists, and most of them mirror a CHECK
 * constraint. The constraint is the backstop against a bad writer; these
 * assertions are about *reporting* it before the write, which is what import's
 * partial-success behaviour depends on.
 */
import { describe, expect, it } from 'vite-plus/test'
import {
  abilityRejections,
  catalogueRejections,
  playingTimeRejections,
  validateRecord,
  validateRecords,
} from '../src/validation/index.js'
import { ids, soundSave } from './fixtures/save.js'

const soundPlayer = {
  id: ids.keeper,
  club_id: ids.club,
  name: 'A. Keeper',
  current_ability_stars: 3.5,
  current_ability_scale: 'first_team',
  potential_floor: 3,
  potential_ceiling: 4.5,
}

describe('a sound record passes and comes back with the DDL defaults applied', () => {
  it('applies the defaults rather than leaving them undefined', () => {
    const result = validateRecord('player', soundPlayer)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.contract_type).toBe('full_time')
    expect(result.value.ownership).toBe('owned')
    expect(result.value.homegrown_status).toBe('none')
    expect(result.value.availability).toBe('available')
    expect(result.value.hierarchy).toBe('other')
    // `null` means no wage, and is distinct from 0.
    expect(result.value.wage_amount).toBeNull()
  })

  it('defaults a save to GBP, which labels figures and converts nothing', () => {
    const result = validateRecord('save', {
      id: ids.save,
      name: 'Road to Europe',
      manager_name: 'A. Manager',
      save_type: 'single_club',
      game_label: 'FM26',
    })
    expect(result.ok && result.value.display_currency).toBe('GBP')
  })

  it('needs a save to have a name, and labels its rejections with it (client ADR 0031 §3)', () => {
    const { name, ...unnamed } = soundSave().save
    expect(validateRecord('save', unnamed).ok).toBe(false)
    expect(validateRecord('save', { ...unnamed, name: '  ' }).ok).toBe(false)

    const result = validateRecord('save', { ...unnamed, name, manager_name: '' })
    expect(result.ok ? [] : result.rejections).toMatchObject([
      { label: 'Road to Europe', path: ['manager_name'] },
    ])
  })
})

describe('a completed club tenure must end on or after its start', () => {
  const club = {
    id: ids.club,
    save_id: ids.save,
    name: 'Hartlepool United',
    tenure_start: '2026-07-01',
  }

  it('accepts a tenure that ends on its start date', () => {
    expect(validateRecord('club', { ...club, tenure_end: club.tenure_start }).ok).toBe(true)
  })

  it('rejects a tenure that ends before its start', () => {
    const result = validateRecord('club', { ...club, tenure_end: '2026-06-30' })
    expect(result.rejections).toMatchObject([{ rule: 'shape', path: ['tenure_end'] }])
  })
})

describe('stars carry their scale, in half steps', () => {
  it('rejects a third of a star', () => {
    const result = validateRecord('player', { ...soundPlayer, current_ability_stars: 3.2 })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]?.message).toContain('half steps')
  })

  it('rejects more than five stars', () => {
    const result = validateRecord('player', { ...soundPlayer, current_ability_stars: 6 })
    expect(result.ok).toBe(false)
  })

  it('refuses an ability with no scale', () => {
    const { current_ability_scale: _omitted, ...noScale } = soundPlayer
    const result = validateRecord('player', noScale)
    expect(result.ok).toBe(false)
    expect(result.rejections.some((r) => r.path.includes('current_ability_scale'))).toBe(true)
  })

  it('refuses a scale the vocabulary does not define', () => {
    const result = validateRecord('player', { ...soundPlayer, current_ability_scale: 'reserves' })
    expect(result.ok).toBe(false)
  })
})

describe('potential is a range on the first-team scale', () => {
  it('rejects a ceiling below its floor', () => {
    const result = validateRecord('player', {
      ...soundPlayer,
      potential_floor: 4,
      potential_ceiling: 2,
    })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]?.path).toEqual(['potential_ceiling'])
  })

  it('accepts a floor equal to its ceiling', () => {
    const result = validateRecord('player', {
      ...soundPlayer,
      potential_floor: 4,
      potential_ceiling: 4,
    })
    expect(result.ok).toBe(true)
  })
})

describe('current ability may not exceed potential (client ADR 0016 §8)', () => {
  const rules = (overrides: object) =>
    validateRecord('player', { ...soundPlayer, ...overrides }).rejections.map((r) => r.rule)

  it('rejects a first-team CA above the ceiling, on the current-ability path', () => {
    const result = validateRecord('player', { ...soundPlayer, current_ability_stars: 5 })
    expect(result.ok).toBe(false)
    expect(result.rejections).toMatchObject([
      {
        rule: 'ca_above_potential',
        path: ['current_ability_stars'],
        label: 'A. Keeper',
        message: "Current ability can't be higher than potential — 5★ against 4.5★.",
      },
    ])
  })

  it('accepts a CA equal to the top of the potential', () => {
    expect(rules({ current_ability_stars: 4.5 })).toEqual([])
  })

  it('compares against the fixed value when potential is fixed', () => {
    const fixed = { potential_floor: 3.5, potential_ceiling: 3.5 }
    expect(rules({ ...fixed, current_ability_stars: 3.5 })).toEqual([])
    expect(rules({ ...fixed, current_ability_stars: 4 })).toEqual(['ca_above_potential'])
  })

  it('leaves a youth-scale CA uncompared, since potential is first-team stars', () => {
    expect(
      rules({ current_ability_scale: 'youth', current_ability_stars: 5, potential_ceiling: 3 }),
    ).toEqual([])
  })

  it('is not reported over a broken potential range, which the shape rule owns', () => {
    const result = validateRecord('player', {
      ...soundPlayer,
      current_ability_stars: 4,
      potential_floor: 4,
      potential_ceiling: 2,
    })
    expect(result.rejections.map((r) => r.rule)).toEqual(['shape'])
  })
})

describe('playing time fits the best position', () => {
  const rules = (overrides: object) =>
    validateRecord('player', { ...soundPlayer, ...overrides }).rejections.map((r) => r.rule)

  it('is one of the 14 codes, or null', () => {
    expect(rules({ playing_time: null })).toEqual([])
    expect(rules({ best_position: 'GK', playing_time: 'star_player' })).toEqual([])
    expect(rules({ playing_time: 'Star Player' })).toEqual(['shape'])
    expect(rules({ playing_time: 'rotation' })).toEqual(['shape'])
  })

  it('gives a goalkeeper the goalkeeper block and refuses the outfield one', () => {
    expect(rules({ best_position: 'GK', playing_time: 'first_choice_goalkeeper' })).toEqual([])
    const result = validateRecord('player', {
      ...soundPlayer,
      best_position: 'GK',
      playing_time: 'regular_starter',
    })
    expect(result.rejections).toMatchObject([
      {
        rule: 'playing_time_not_for_position',
        path: ['playing_time'],
        message:
          "Regular Starter is an outfield player's playing time, and this player is a goalkeeper.",
      },
    ])
  })

  it('gives everyone else the outfield block, including a player with no best position', () => {
    expect(rules({ best_position: 'DC', playing_time: 'squad_player' })).toEqual([])
    expect(rules({ best_position: 'DC', playing_time: 'backup' })).toEqual([
      'playing_time_not_for_position',
    ])
    const result = validateRecord('player', {
      ...soundPlayer,
      best_position: null,
      playing_time: 'cup_goalkeeper',
    })
    expect(result.rejections[0]?.message).toBe(
      "Cup Goalkeeper is a goalkeeper's playing time, and this player has no best position, so counts as outfield.",
    )
  })

  it('offers the prospect categories at any age, in either list', () => {
    for (const best_position of ['GK', 'ST']) {
      expect(rules({ best_position, age: 34, playing_time: 'breakthrough_prospect' })).toEqual([])
    }
  })
})

describe('co-nullability: an amount always records its period, a range both ends', () => {
  it('rejects a wage with no period', () => {
    const result = validateRecord('player', { ...soundPlayer, wage_amount: 2500 })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]?.path).toEqual(['wage_period'])
  })

  it('accepts no wage at all, which is not a wage of zero', () => {
    const result = validateRecord('player', { ...soundPlayer, wage_amount: null })
    expect(result.ok && result.value.wage_amount).toBeNull()
  })

  it('rejects half a transfer value range', () => {
    const result = validateRecord('player', { ...soundPlayer, transfer_value_low: 1_000_000 })
    expect(result.ok).toBe(false)
  })

  it('rejects a high below its low', () => {
    const result = validateRecord('player', {
      ...soundPlayer,
      transfer_value_low: 2_000_000,
      transfer_value_high: 1_000_000,
    })
    expect(result.ok).toBe(false)
  })

  it('rejects a wage budget with no period', () => {
    const result = validateRecord('season', {
      id: ids.season,
      club_id: ids.club,
      label: '2026/27',
      start_date: '2026-07-01',
      end_date: '2027-06-30',
      wage_budget: 125000,
    })
    expect(result.ok).toBe(false)
  })
})

describe('a season is a label plus two real dates', () => {
  const season = {
    id: ids.season,
    club_id: ids.club,
    label: '2026/27',
    start_date: '2026-07-01',
    end_date: '2027-06-30',
  }

  it('rejects a blank label', () => {
    expect(validateRecord('season', { ...season, label: '   ' }).ok).toBe(false)
  })

  it('rejects a date that does not exist', () => {
    expect(validateRecord('season', { ...season, end_date: '2027-02-30' }).ok).toBe(false)
  })

  it('rejects an end before the start', () => {
    expect(validateRecord('season', { ...season, end_date: '2026-06-30' }).ok).toBe(false)
  })

  it('accepts a free-text label, because season naming differs by country', () => {
    expect(validateRecord('season', { ...season, label: '2027' }).ok).toBe(true)
  })
})

describe('positions are drawn from the catalogue', () => {
  it('rejects a best position the game does not define', () => {
    const result = validateRecord('player', { ...soundPlayer, best_position: 'SW' })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]?.rule).toBe('slot_code_unknown')
  })

  it('takes a best position only as one of the 14 base positions', () => {
    expect(validateRecord('player', { ...soundPlayer, best_position: 'DM' }).ok).toBe(true)
    const result = validateRecord('player', { ...soundPlayer, best_position: 'DCR' })
    expect(result.ok).toBe(false)
    expect(result.rejections.map((r) => r.rule)).toEqual(['best_position_not_base'])
    expect(result.rejections[0]?.path).toEqual(['best_position'])
  })

  it('rejects a position-set entry that is not a slot code', () => {
    const result = validateRecord('player_position', {
      player_id: ids.keeper,
      slot_code: 'SWEEPER',
    })
    expect(result.ok).toBe(false)
  })

  it('rejects a formation position whose group does not match its slot code', () => {
    const result = validateRecord('formation_position', {
      id: ids.position,
      formation_id: ids.formation,
      slot_code: 'GK',
      position_group: 'Striker',
    })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]?.message).toContain('Goalkeeper')
  })

  it('rejects an unknown formation slot on the slot-code field', () => {
    const result = validateRecord('formation_position', {
      id: ids.position,
      formation_id: ids.formation,
      slot_code: 'SWEEPER',
      position_group: 'Centre-Back',
    })
    expect(result).toMatchObject({
      ok: false,
      rejections: [{ rule: 'slot_code_unknown', path: ['slot_code'] }],
    })
  })
})

describe('a client-generated UUID is never optional', () => {
  it('rejects a record with no id, because the server mints none', () => {
    const { id: _omitted, ...noId } = soundPlayer
    expect(validateRecord('player', noId).ok).toBe(false)
  })
})

describe('validation with incomplete records', () => {
  it('reports a missing record without an id or label', () => {
    const result = validateRecord('player', null, 2)
    expect(result.rejections).toMatchObject([
      { id: null, label: null, index: 2, rule: 'shape', path: [] },
    ])
  })

  it('uses the potential floor when no ceiling is supplied', () => {
    const { potential_ceiling: _omitted, ...record } = soundPlayer
    expect(
      abilityRejections({ ...record, current_ability_stars: 4 }, { entity: 'player' }),
    ).toMatchObject([{ rule: 'ca_above_potential', path: ['current_ability_stars'] }])
  })

  it('leaves a missing ability rating to shape validation', () => {
    expect(
      abilityRejections({ current_ability_scale: 'first_team' }, { entity: 'player' }),
    ).toEqual([])
  })

  it('uses the raw code when an unknown playing-time category has no label', () => {
    expect(
      playingTimeRejections({ playing_time: 'unknown_category' }, { entity: 'player' })[0]?.message,
    ).toContain('unknown_category')
  })

  it('leaves a missing formation position group to shape validation', () => {
    expect(
      catalogueRejections(
        'formation_position',
        { slot_code: 'GK' },
        { entity: 'formation_position' },
      ),
    ).toEqual([])
  })
})

describe('a collection keeps its valid rows and names the rest', () => {
  it('is a partial success, not an abort', () => {
    const { accepted, rejections } = validateRecords('player', [
      soundPlayer,
      { ...soundPlayer, id: ids.defender, name: 'B. Broken', current_ability_stars: 3.3 },
      { ...soundPlayer, id: ids.otherClub, name: 'C. Fine' },
    ])
    expect(accepted).toHaveLength(2)
    expect(rejections).toHaveLength(1)
    // The user is told *which player* was dropped.
    expect(rejections[0]?.label).toBe('B. Broken')
    expect(rejections[0]?.index).toBe(1)
  })

  it('reports every bad field of a row, not just the first', () => {
    const { rejections } = validateRecords('player', [
      { ...soundPlayer, current_ability_stars: 9, name: '  ' },
    ])
    expect(rejections.length).toBeGreaterThan(1)
  })
})

describe('a nationality is a known catalogue code (client ADR 0013)', () => {
  it('accepts an ISO code and a home nation', () => {
    expect(validateRecord('player', { ...soundPlayer, nationality: 'BR' }).ok).toBe(true)
    expect(validateRecord('player', { ...soundPlayer, nationality: 'GB-ENG' }).ok).toBe(true)
  })

  it('rejects GB, because FM has no UK nation', () => {
    const result = validateRecord('player', { ...soundPlayer, nationality: 'GB' })
    expect(result.ok).toBe(false)
    expect(result.rejections[0]).toMatchObject({ rule: 'nation_unknown', path: ['nationality'] })
  })

  it("rejects FM's own three-letter codes", () => {
    const result = validateRecord('player', { ...soundPlayer, nationality: 'ENG' })
    expect(result.rejections[0]?.rule).toBe('nation_unknown')
  })
})

describe('an age FM does not allow', () => {
  it.each([13, 51, 19.5])('refuses %s with a message that names the range', (age) => {
    expect(validateRecord('player', { ...soundPlayer, age }).rejections).toMatchObject([
      { path: ['age'], message: 'Age must be a whole number between 14 and 50.' },
    ])
  })
})
