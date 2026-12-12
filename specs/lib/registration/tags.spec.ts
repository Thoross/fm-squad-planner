import { ENTITY_SCHEMAS, type Player, type Season } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vitest'
import { registration } from '#lib/registration/registration.ts'
import { playerTags } from '#lib/registration/tags.ts'

const CLUB = crypto.randomUUID()

/** A registered first-teamer unless told otherwise: owned, 24, full time, not foreign. */
function p(name: string, fields: Partial<Player> = {}): Player {
  return ENTITY_SCHEMAS.player.parse({
    id: crypto.randomUUID(),
    club_id: CLUB,
    name,
    age: 24,
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
    counts_as_foreign: false,
    ...fields,
  })
}

/** A season with no limits and every toggle on, as the package defaults it. */
function s(fields: Partial<Season> = {}): Season {
  return ENTITY_SCHEMAS.season.parse({
    id: crypto.randomUUID(),
    club_id: CLUB,
    label: '2026/27',
    start_date: '2026-07-01',
    end_date: '2027-06-30',
    ...fields,
  })
}

/** The tags `player` carries in a squad of just them, under `season`. */
function tagsOf(player: Player, season: Season = s()) {
  return playerTags(registration([player], season), player)
}

describe('a player’s registration tags', () => {
  it('joins every exemption into one tag, with each reason in full as its meaning', () => {
    const season = s({ counts_u21: false, counts_youth_contract: false, counts_loaned_out: false })
    const player = p('Theo Blake', { age: 19, contract_type: 'youth', ownership: 'loaned_out' })

    expect(tagsOf(player, season)).toEqual([
      {
        kind: 'exempt',
        text: 'U21 · Yth · Out',
        meaning: 'Exempt: under 21, youth contract, loaned out',
      },
    ])
  })

  it('shortens each exemption as the ADR names it', () => {
    const season = s({
      counts_u21: false,
      counts_u18: false,
      counts_youth_contract: false,
      counts_amateur_contract: false,
    })
    const young = p('Young', { age: 16, contract_type: 'amateur' })

    expect(tagsOf(young, season)[0]!.text).toBe('U21 · U18 · Am')
  })

  it('gives an exempt player no foreign tag, known or not', () => {
    const season = s({ counts_u21: false })

    for (const counts_as_foreign of [true, null]) {
      const tags = tagsOf(p('Exempt', { age: 19, counts_as_foreign }), season)
      expect(tags.map((t) => t.kind)).toEqual(['exempt'])
    }
  })

  it('tags a registered foreign player F', () => {
    expect(tagsOf(p('Foreign', { counts_as_foreign: true }))).toEqual([
      { kind: 'foreign', text: 'F', meaning: 'Registered and counts as foreign' },
    ])
  })

  it('tags a registered player of unknown foreign status F?', () => {
    expect(tagsOf(p('Maybe', { counts_as_foreign: null }))).toEqual([
      { kind: 'foreign_unknown', text: 'F?', meaning: 'Registered, and foreign status is unknown' },
    ])
  })

  it('tags a player counted only because their age is unknown age?', () => {
    const player = p('Ageless', { age: null, counts_as_foreign: null })

    expect(tagsOf(player, s({ counts_u21: false }))).toEqual([
      { kind: 'foreign_unknown', text: 'F?', meaning: 'Registered, and foreign status is unknown' },
      { kind: 'age_unknown', text: 'age?', meaning: 'Counted because the age is unknown' },
    ])
  })

  it('gives a registered player who is not foreign no tags', () => {
    expect(tagsOf(p('Local'))).toEqual([])
  })
  it('leads with whether they can play and whose they are', () => {
    const text = (player: Player, season?: Season) => tagsOf(player, season).map((t) => t.text)
    const hurt = p('Hurt', { availability: 'injured', availability_note: 'Hamstring' })
    expect(tagsOf(hurt)[0]).toMatchObject({ text: 'Injured', meaning: 'Injured: Hamstring' })
    expect(text(p('Away', { availability: 'long_term_absent' }))).toEqual(['Absent'])
    expect(text(p('Guest', { ownership: 'on_loan' }))).toEqual(['On loan'])
    expect(text(p('Lent', { ownership: 'loaned_out' }))).toEqual(['Loaned out'])
    // Exempt for it, the exemption's `Out` says so already.
    expect(text(p('Lent', { ownership: 'loaned_out' }), s({ counts_loaned_out: false }))).toEqual([
      'Out',
    ])
  })
})
