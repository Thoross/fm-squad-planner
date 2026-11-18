// The create form's draft (ADR 0006): what it opens with, when it is dirty, and
// how it becomes a player the shared package accepts.
import { describe, expect, it } from 'vitest'
import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  CHOICES,
  CONTRACT_TYPE_OPTIONS,
  choose,
  sectionOf,
  PLAYING_TIME_OPTIONS,
  buildPlayer,
  contractSummary,
  fieldOf,
  firstInvalid,
  isDirty,
  keyIn,
  newDraft,
  type PlayerDraft,
} from '#lib/players/draft.ts'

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

  it('summarises the block as its defaults read', () => {
    expect(contractSummary(newDraft({}))).toBe('Full-time · Owned · Not homegrown')
    expect(
      contractSummary({
        ...newDraft({}),
        contractType: 'youth',
        ownership: 'on_loan',
        homegrown: 'trained_at_club',
      }),
    ).toBe('Youth · On loan · Trained at club')
  })
})

describe('dirty', () => {
  it('is any change from what the form opened with', () => {
    const prefill = { name: 'Marc Guéhi' }
    expect(isDirty(newDraft(prefill), prefill)).toBe(false)
    expect(isDirty({ ...newDraft(prefill), age: 24 }, prefill)).toBe(true)
    expect(isDirty({ ...newDraft(prefill), positions: ['GK'] }, prefill)).toBe(true)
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

  it('offer the outfield playing times, since the form sets no best position', () => {
    const keys = PLAYING_TIME_OPTIONS.map((o) => o.key)
    expect(keys).toContain('impact_sub')
    expect(keys).not.toContain('cup_goalkeeper')
    expect(PLAYING_TIME_OPTIONS[0]).toEqual({ key: 'star_player', label: 'Star Player' })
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

describe('the sections', () => {
  it('hold each field, and nothing holds the form', () => {
    expect(sectionOf('age')).toBe('details')
    expect(sectionOf('potential')).toBe('ratings')
    expect(sectionOf('counts_as_foreign')).toBe('contract')
    expect(sectionOf('form')).toBeNull()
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
    expect(firstInvalid(at('ownership', 'contract_expiry'))).toBe('contract_expiry')
    expect(firstInvalid(at('version'))).toBe('form')
    expect(firstInvalid([])).toBeNull()
  })
})
