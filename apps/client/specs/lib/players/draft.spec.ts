// The create form's draft (ADR 0006): what it opens with, when it is dirty, and
// how it becomes a player the shared package accepts.
import { describe, expect, it } from 'vite-plus/test'
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  CHOICES,
  CONTRACT_TYPE_OPTIONS,
  choose,
  bestPositionOptions,
  bestRoleKey,
  bestRoleOptions,
  buildPlayer,
  fieldOf,
  firstInvalid,
  invalidFields,
  isDirty,
  keyIn,
  newDraft,
  playingTimeOptions,
  setBestPosition,
  setBestRole,
  setPositions,
  type PlayerDraft,
} from '#lib/players/draft.ts'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'

const ids = { id: crypto.randomUUID(), club_id: crypto.randomUUID() }

/** A draft that saves: the fields a player needs, the rest left as opened. */
function filled(change: Partial<PlayerDraft> = {}): PlayerDraft {
  return {
    ...newDraft({ name: 'Marc Guéhi' }),
    currentAbility: 3.5,
    potentialFloor: 4,
    potentialCeiling: 4,
    positions: ['DC', 'DCL', 'DCR'],
    ...change,
  }
}

function rejected(draft: PlayerDraft) {
  const built = buildPlayer(draft, ids)
  if (built.ok) {
    throw new Error('expected the draft to be refused')
  }
  return built.rejections.map((r) => [r.path.join('.'), r.message])
}

describe('a new draft', () => {
  it('takes the prefilled name and the defaults the block summarises', () => {
    const draft = newDraft({ name: 'Marc Guéhi' })
    expect(draft).toMatchObject({
      name: 'Marc Guéhi',
      age: null,
      nationality: null,
      currentAbility: null,
      scale: 'first_team',
      positions: [],
      contractType: 'full_time',
      ownership: 'owned',
      homegrown: 'none',
      countsAsForeign: 'unknown',
      playingTime: null,
    })
    expect(newDraft({}).name).toBe('')
  })

  it('opens a prefilled slot as its base position, as the depth chart’s Create passes it', () => {
    expect(newDraft({ name: 'Ben White', positions: ['DCR'] }).positions).toEqual(['DC'])
  })

  it('takes a target’s role as the best role, as Sign a player passes it', () => {
    expect(newDraft({ bestRole: 'Ball-Playing Centre-Back' }).bestRole).toBe(
      'Ball-Playing Centre-Back',
    )
    expect(newDraft({}).bestRole).toBe('')
  })

  it('takes the contract expiry its caller opens with, the season’s end', () => {
    expect(newDraft({ contractExpiry: '2027-06-30' }).contractExpiry).toBe('2027-06-30')
    expect(newDraft({}).contractExpiry).toBeNull()
  })

  it('puts the wage in the period it is opened with, the season’s, else per week', () => {
    expect(newDraft({ wagePeriod: 'per_annum' }).wagePeriod).toBe('per_annum')
    expect(newDraft({}).wagePeriod).toBe('per_week')
  })
})

describe('dirty', () => {
  it('is any change from what the form opened with', () => {
    const prefill = { name: 'Marc Guéhi' }
    expect(isDirty(newDraft(prefill), prefill)).toBe(false)
    expect(isDirty({ ...newDraft(prefill), age: 24 }, prefill)).toBe(true)
    expect(isDirty({ ...newDraft(prefill), positions: ['GK'] }, prefill)).toBe(true)
    const yearly = { name: 'Marc Guéhi', wagePeriod: 'per_annum' } as const
    expect(isDirty(newDraft(yearly), yearly)).toBe(false)
  })
})

describe('the options', () => {
  it("list a vocabulary in the package's order, with the client's labels", () => {
    expect(CONTRACT_TYPE_OPTIONS.map((o) => o.label)).toEqual([
      'Youth',
      'Amateur',
      'Part-time',
      'Full-time',
    ])
  })

  it('offer the outfield playing times without a best position, and the keeper’s for GK', () => {
    const outfield = playingTimeOptions(null).map((o) => o.key)
    expect(outfield).toContain('impact_sub')
    expect(outfield).not.toContain('cup_goalkeeper')
    expect(playingTimeOptions(null)[0]).toEqual({ key: 'star_player', label: 'Star Player' })
    expect(playingTimeOptions('GK').map((o) => o.key)).toContain('cup_goalkeeper')
    expect(playingTimeOptions('GK').map((o) => o.key)).not.toContain('impact_sub')
  })

  it('hand back a vocabulary value typed, or none', () => {
    expect(keyIn(['owned', 'on_loan'], 'on_loan')).toBe('on_loan')
    expect(keyIn(['owned', 'on_loan'], 'nonsense')).toBeNull()
    expect(keyIn(['owned', 'on_loan'], null)).toBeNull()
  })
})

describe('the choices', () => {
  it("set a draft field from its select's key, kept to the vocabulary", () => {
    const draft = newDraft({})
    const ownership = CHOICES.find((choice) => choice.field === 'ownership')!
    choose(draft, ownership, 'on_loan')
    expect(draft.ownership).toBe('on_loan')
    const playingTime = CHOICES.find((choice) => choice.field === 'playing_time')!
    choose(draft, playingTime, 'cup_goalkeeper')
    expect(draft.playingTime).toBeNull()
    choose(draft, playingTime, 'impact_sub')
    expect(draft.playingTime).toBe('impact_sub')
  })
})

describe('best position', () => {
  it('offers the base positions the set covers, once each, in pitch order', () => {
    expect(bestPositionOptions(['MCR', 'DCL', 'DC', 'DCR', 'GK']).map((o) => o.key)).toEqual([
      'GK',
      'DC',
      'MC',
    ])
    expect(bestPositionOptions([])).toEqual([])
  })

  it('is cleared when the set stops covering it, and kept while it still does', () => {
    const draft = filled({ positions: ['DC', 'DCR', 'DM'], bestPosition: 'DC' })
    setPositions(draft, ['DCR', 'DM'])
    expect(draft.bestPosition).toBe('DC')
    setPositions(draft, ['DM', 'ST'])
    expect(draft).toMatchObject({ positions: ['DM', 'ST'], bestPosition: null })
  })

  it('is the only base when the set covers one', () => {
    const draft = filled({ positions: [] })
    setPositions(draft, ['DC', 'DCR'])
    expect(draft.bestPosition).toBe('DC')
    setPositions(draft, ['DC', 'DM'])
    expect(draft.bestPosition).toBe('DC')
    setPositions(draft, ['DM'])
    expect(draft.bestPosition).toBe('DM')
  })

  it('makes a goalkeeper-only set offer the goalkeeper playing times', () => {
    const draft = filled({ positions: [] })
    setPositions(draft, ['GK'])
    expect(draft.bestPosition).toBe('GK')
    const playingTime = CHOICES.find((choice) => choice.key === 'playingTime')!
    expect(playingTime.options(draft).map((option) => option.key)).toContain('cup_goalkeeper')
  })

  it('opens as the only base a prefilled slot covers', () => {
    expect(newDraft({ positions: ['DCR'] }).bestPosition).toBe('DC')
    expect(newDraft({}).bestPosition).toBeNull()
  })

  it('takes only a base position the set covers', () => {
    const draft = filled({ positions: ['DC', 'DM'] })
    setBestPosition(draft, 'DM')
    expect(draft.bestPosition).toBe('DM')
    setBestPosition(draft, 'ST')
    expect(draft.bestPosition).toBeNull()
  })

  it('drops a playing time the new best position cannot have', () => {
    const draft = filled({ positions: ['GK', 'DC'], playingTime: 'impact_sub' })
    setBestPosition(draft, 'DC')
    expect(draft.playingTime).toBe('impact_sub')
    setBestPosition(draft, 'GK')
    expect(draft.playingTime).toBeNull()
  })

  it('is stored as the package’s best_position', () => {
    expect(buildPlayer(filled({ bestPosition: 'DC' }), ids)).toMatchObject({
      player: { best_position: 'DC' },
    })
  })
})

describe('a draft of a stored player', () => {
  const stored = ENTITY_SCHEMAS.player.parse({
    ...ids,
    name: 'Jordan Pickford',
    age: 32,
    nationality: 'GB-ENG',
    best_position: 'GK',
    best_role: 'SK',
    current_ability_stars: 4,
    current_ability_scale: 'first_team',
    potential_floor: 4,
    potential_ceiling: 4.5,
    contract_expiry: '2027-06-30',
    contract_type: 'full_time',
    playing_time: 'cup_goalkeeper',
    ownership: 'owned',
    homegrown_status: 'trained_in_country',
    counts_as_foreign: false,
    availability: 'injured',
    availability_note: 'Back in two weeks',
    transfer_value_low: 20000000,
    transfer_value_high: 30000000,
    wage_amount: 5200000,
    wage_period: 'per_annum',
    hierarchy: 'team_leader',
    notes: 'Penalty saver',
    version: 3,
    created_at: '2026-11-14T12:00:00.000Z',
    updated_at: '2026-11-15T12:00:00.000Z',
  })

  it('opens a player with no best position as the only base they cover', () => {
    const unset = { ...stored, best_position: null }
    expect(newDraft({ player: { player: unset, positions: ['GK'] } }).bestPosition).toBe('GK')
    expect(newDraft({ player: { player: unset, positions: ['GK', 'DC'] } }).bestPosition).toBeNull()
  })

  it('opens with every field the player has', () => {
    expect(newDraft({ player: { player: stored, positions: ['GK'] } })).toEqual({
      name: 'Jordan Pickford',
      age: 32,
      nationality: 'GB-ENG',
      currentAbility: 4,
      scale: 'first_team',
      potentialFloor: 4,
      potentialCeiling: 4.5,
      positions: ['GK'],
      bestPosition: 'GK',
      contractExpiry: '2027-06-30',
      wage: 5200000,
      wagePeriod: 'per_annum',
      transferValueLow: 20000000,
      transferValueHigh: 30000000,
      contractType: 'full_time',
      playingTime: 'cup_goalkeeper',
      ownership: 'owned',
      homegrown: 'trained_in_country',
      countsAsForeign: 'no',
      bestRole: 'SK',
      hierarchy: 'team_leader',
      availability: 'injured',
      availabilityNote: 'Back in two weeks',
      notes: 'Penalty saver',
    })
  })

  it('keeps a stored expiry, even none, over the season’s end', () => {
    const unset = { ...stored, contract_expiry: null }
    const prefill = { player: { player: unset, positions: ['GK' as const] } }
    expect(newDraft({ ...prefill, contractExpiry: '2028-06-30' }).contractExpiry).toBeNull()
  })

  it('opens a fixed potential with no ceiling, as the sliders hold it', () => {
    const fixed = { ...stored, potential_ceiling: 4 }
    expect(newDraft({ player: { player: fixed, positions: ['GK'] } }).potentialCeiling).toBeNull()
  })

  it('opens counts as foreign as the select’s key', () => {
    const opened = (counts_as_foreign: boolean | null) =>
      newDraft({ player: { player: { ...stored, counts_as_foreign }, positions: ['GK'] } })
        .countsAsForeign
    expect([opened(true), opened(false), opened(null)]).toEqual(['yes', 'no', 'unknown'])
  })

  it('folds a stored side-slot best position into its base', () => {
    const side = { ...stored, best_position: 'DCR', playing_time: null }
    expect(newDraft({ player: { player: side, positions: ['DCR'] } }).bestPosition).toBe('DC')
  })

  it('opens a stored set of side slots as the bases they cover, as the grid shows them', () => {
    const side = { ...stored, best_position: 'DC', playing_time: null }
    const positions = ['DCR', 'DML', 'DCL', 'DMR', 'WBR'] as const
    expect(newDraft({ player: { player: side, positions } }).positions).toEqual(['DC', 'WBR', 'DM'])
  })

  it('keeps a stored wage’s period, and gives one with no wage the season’s', () => {
    const player = { player: stored, positions: ['GK' as const] }
    expect(newDraft({ player, wagePeriod: 'per_week' }).wagePeriod).toBe('per_annum')
    const unpaid = { ...player, player: { ...stored, wage_amount: null, wage_period: null } }
    expect(newDraft({ player: unpaid, wagePeriod: 'per_annum' }).wagePeriod).toBe('per_annum')
  })

  it('is clean until something changes', () => {
    const prefill = { player: { player: stored, positions: ['GK'] as const } }
    expect(isDirty(newDraft(prefill), prefill)).toBe(false)
    expect(isDirty({ ...newDraft(prefill), notes: '' }, prefill)).toBe(true)
  })

  it('builds back into the same player, keeping its id, club, creation and wage period', () => {
    const draft = newDraft({ player: { player: stored, positions: ['GK'] } })
    const built = buildPlayer(draft, stored)
    // The store sets the version and the update stamp; the rest comes back as it was.
    const unchanged: Partial<typeof stored> = { ...stored }
    delete unchanged.version
    delete unchanged.updated_at
    expect(built).toEqual({ ok: true, player: unchanged, positions: ['GK'] })
  })
})

describe('the new fields', () => {
  it('store a blank best role, availability note and notes as unset', () => {
    expect(
      buildPlayer(filled({ bestRole: ' ', availabilityNote: '', notes: '  ' }), ids),
    ).toMatchObject({ player: { best_role: null, availability_note: null, notes: null } })
  })

  it('store availability, hierarchy and the trimmed texts', () => {
    expect(
      buildPlayer(
        filled({
          availability: 'long_term_absent',
          availabilityNote: ' ACL ',
          hierarchy: 'influential',
          bestRole: ' BPD ',
          notes: 'Sell in January',
        }),
        ids,
      ),
    ).toMatchObject({
      player: {
        availability: 'long_term_absent',
        availability_note: 'ACL',
        hierarchy: 'influential',
        best_role: 'BPD',
        notes: 'Sell in January',
      },
    })
  })

  it('take one transfer value as both ends of the range', () => {
    expect(buildPlayer(filled({ transferValueLow: 5000000 }), ids)).toMatchObject({
      player: { transfer_value_low: 5000000, transfer_value_high: 5000000 },
    })
    expect(buildPlayer(filled({ transferValueHigh: 7000000 }), ids)).toMatchObject({
      player: { transfer_value_low: 7000000, transfer_value_high: 7000000 },
    })
    expect(rejected(filled({ transferValueLow: 9000000, transferValueHigh: 7000000 }))).toEqual([
      ['transfer_value_high', 'A transfer value cannot have a high below its low.'],
    ])
  })
})

describe('current ability above potential', () => {
  it('is refused on the first-team scale, in the package’s words', () => {
    expect(
      rejected(filled({ currentAbility: 4.5, potentialFloor: 3, potentialCeiling: 4 })),
    ).toEqual([
      [
        'current_ability_stars',
        "Current ability can't be higher than potential — 4.5★ against 4★.",
      ],
    ])
  })

  it('is allowed on the youth scale', () => {
    expect(
      buildPlayer(filled({ currentAbility: 4.5, scale: 'youth', potentialFloor: 3 }), ids).ok,
    ).toBe(true)
  })
})

describe('building the player', () => {
  it('stores what was entered in the package’s forms', () => {
    const built = buildPlayer(
      filled({
        age: 24,
        nationality: 'GB-ENG' as NationCode,
        contractExpiry: '2027-05-31',
        wage: 45000,
        countsAsForeign: 'no',
        playingTime: 'regular_starter',
      }),
      ids,
    )
    expect(built).toMatchObject({
      ok: true,
      positions: ['DC', 'DCL', 'DCR'],
      player: {
        ...ids,
        name: 'Marc Guéhi',
        age: 24,
        nationality: 'GB-ENG',
        best_position: null,
        current_ability_stars: 3.5,
        current_ability_scale: 'first_team',
        potential_floor: 4,
        potential_ceiling: 4,
        contract_expiry: '2027-05-31',
        wage_amount: 45000,
        wage_period: 'per_week',
        counts_as_foreign: false,
        playing_time: 'regular_starter',
      },
    })
  })

  it('leaves blank optional fields unset, and Unknown as null', () => {
    const built = buildPlayer(filled({ name: '  Marc Guéhi ' }), ids)
    expect(built).toMatchObject({
      ok: true,
      player: {
        name: 'Marc Guéhi',
        age: null,
        nationality: null,
        contract_expiry: null,
        wage_amount: null,
        wage_period: null,
        counts_as_foreign: null,
      },
    })
    expect(buildPlayer(filled({ countsAsForeign: 'yes' }), ids)).toMatchObject({
      player: { counts_as_foreign: true },
    })
  })

  it('takes a fixed potential as a ceiling equal to its floor', () => {
    expect(buildPlayer(filled({ potentialCeiling: null }), ids)).toMatchObject({
      player: { potential_floor: 4, potential_ceiling: 4 },
    })
  })

  it('passes the package’s own wording through', () => {
    expect(
      rejected(filled({ name: ' ', currentAbility: null, contractExpiry: '2027-02-31', wage: -5 })),
    ).toEqual([
      ['name', 'Cannot be blank.'],
      ['current_ability_stars', 'Needs a star rating.'],
      ['contract_expiry', 'Not a real date.'],
      ['wage_amount', 'Cannot be negative.'],
    ])
    expect(rejected(filled({ currentAbility: 4.5 }))[0]?.[0]).toBe('current_ability_stars')
  })

  it('refuses an empty position set, in the package’s rejection shape', () => {
    expect(rejected(filled({ positions: [] }))).toEqual([
      ['positions', 'A player needs at least one position'],
    ])
    const built = buildPlayer(filled({ positions: [] }), ids)
    expect(built.ok || built.rejections[0]).toMatchObject({
      entity: 'player',
      id: ids.id,
      label: 'Marc Guéhi',
      rule: 'shape',
    })
  })
})

describe('the field a rejection belongs to', () => {
  it('is the control that owns its path', () => {
    expect(fieldOf(['potential_ceiling'])).toBe('potential')
    expect(fieldOf(['current_ability_scale'])).toBe('current_ability')
    expect(fieldOf(['wage_period'])).toBe('wage')
    expect(fieldOf(['transfer_value_high'])).toBe('transfer_value')
    expect(fieldOf(['best_position'])).toBe('best_position')
    expect(fieldOf(['homegrown_status'])).toBe('homegrown_status')
    expect(fieldOf([])).toBe('form')
    expect(fieldOf(['version'])).toBe('form')
  })

  it('first in Tab order is where focus goes', () => {
    const at = (...paths: string[]) =>
      paths.map(
        (path) => ({ path: [path] }) as unknown as Parameters<typeof firstInvalid>[0][number],
      )
    expect(firstInvalid(at('ownership', 'positions', 'age'))).toBe('age')
    expect(firstInvalid(at('contract_expiry', 'notes'))).toBe('notes')
    expect(firstInvalid(at('version'))).toBe('form')
    expect(firstInvalid([])).toBeNull()
  })

  it('lists every invalid field once, in Tab order, with the form last', () => {
    const at = (...paths: string[]) =>
      paths.map(
        (path) => ({ path: [path] }) as unknown as Parameters<typeof invalidFields>[0][number],
      )
    expect(
      invalidFields(at('version', 'potential_floor', 'name', 'potential_ceiling', 'ownership')),
    ).toEqual(['name', 'potential', 'ownership', 'form'])
  })
})

describe('the best role', () => {
  it('offers the in-possession roles of every group the positions cover, keyed by group', () => {
    const options = bestRoleOptions(['DL', 'WBL'], '')
    expect(options.map((o) => o.key)).toEqual([
      'Full-Back::Full-Back',
      'Full-Back::Inside Full-Back',
      'Full-Back::Inside Wing-Back',
      'Full-Back::Playmaking Wing-Back',
      'Full-Back::Wing-Back',
      'Wing-Back::Advanced Wing-Back',
      'Wing-Back::Inside Wing-Back',
      'Wing-Back::Playmaking Wing-Back',
      'Wing-Back::Wing-Back',
    ])
    expect(options[4]).toMatchObject({ label: 'Wing-Back', detail: 'Full-Back' })
  })

  it('offers each group once, in catalogue order, however many of its positions are picked', () => {
    const groups = bestRoleOptions(['ST', 'DCL', 'DC'], '').map((o) => o.detail)
    expect([...new Set(groups)]).toEqual(['Centre-Back', 'Striker'])
  })

  it('offers nothing with no positions', () => {
    expect(bestRoleOptions([], '')).toEqual([])
  })

  it('keeps a saved role that is none of the options, as its own option', () => {
    const options = bestRoleOptions(['GK'], 'SK')
    expect(options.at(-1)).toEqual({ key: 'SK', label: 'SK' })
    expect(bestRoleKey(['GK'], 'SK')).toBe('SK')
  })

  it('picks the first group’s option for a bare saved name, matched without case', () => {
    expect(bestRoleKey(['DL', 'WBL'], 'Wing-Back')).toBe('Full-Back::Wing-Back')
    expect(bestRoleOptions(['DL', 'WBL'], 'Wing-Back')).toHaveLength(9)
    expect(bestRoleKey(['DL'], '')).toBeNull()
    expect(bestRoleKey(['DL'], 'inside full-back')).toBe('Full-Back::Inside Full-Back')
    expect(bestRoleOptions(['DL'], 'inside full-back')).toHaveLength(5)
  })

  it('keeps a saved key’s group while the positions cover it', () => {
    expect(bestRoleKey(['DL', 'WBL'], 'Wing-Back::Wing-Back')).toBe('Wing-Back::Wing-Back')
    // Its group gone, the name finds the first covered group that has it.
    expect(bestRoleKey(['DL'], 'Wing-Back::Wing-Back')).toBe('Full-Back::Wing-Back')
  })

  it('names a saved key no covered group has by its role', () => {
    expect(bestRoleKey(['GK'], 'Wing-Back::Advanced Wing-Back')).toBe(
      'Wing-Back::Advanced Wing-Back',
    )
    expect(bestRoleOptions(['GK'], 'Wing-Back::Advanced Wing-Back').at(-1)).toEqual({
      key: 'Wing-Back::Advanced Wing-Back',
      label: 'Advanced Wing-Back',
    })
  })

  it('holds the picked key, and clears to blank', () => {
    const draft = filled()
    setBestRole(draft, 'Wing-Back::Advanced Wing-Back')
    expect(draft.bestRole).toBe('Wing-Back::Advanced Wing-Back')
    setBestRole(draft, null)
    expect(draft.bestRole).toBe('')
  })

  it('saves the role as group::name, a bare name keyed by the first covered group', () => {
    const saved = (positions: PlayerDraft['positions'], bestRole: string) => {
      const built = buildPlayer(filled({ positions, bestRole }), ids)
      return built.ok ? built.player.best_role : built
    }
    expect(saved(['DL', 'WBL'], 'Wing-Back::Wing-Back')).toBe('Wing-Back::Wing-Back')
    expect(saved(['DC'], 'Ball-Playing Centre-Back')).toBe('Centre-Back::Ball-Playing Centre-Back')
    expect(saved(['GK'], ' SK ')).toBe('SK')
  })
})
