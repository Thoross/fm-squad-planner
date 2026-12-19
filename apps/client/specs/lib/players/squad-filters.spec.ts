import { describe, expect, it } from 'vite-plus/test'
import type { Player } from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  activeFilters,
  matches,
  nobodyMatches,
  noFilters,
  withoutGroup,
  type FilterContext,
  type SquadFilters,
} from '#lib/players/squad-filters.ts'
import type { SquadMember } from '#lib/players/squad.ts'
import type { TagKind } from '#lib/registration/tags.ts'
import { player } from '#specs/fixtures/utils.ts'

const member = (row: Partial<Player> = {}, positions: SlotCode[] = ['DC']): SquadMember => ({
  player: { ...player(crypto.randomUUID(), 'Alan Able'), ...row },
  positions,
  nation: null,
})

const context = (kinds: readonly TagKind[] = [], unassigned = false): FilterContext => ({
  tagKinds: () => kinds,
  unassigned: () => unassigned,
  seasonEnd: '2026-06-30',
  seasonLabel: '2025/26',
  formationName: '4-4-2',
})

const filtered = (picks: Partial<SquadFilters>) => ({ ...noFilters(), ...picks })

describe('matching', () => {
  it('lets everyone through with no filters', () => {
    expect(matches(noFilters(), member(), context())).toBe(true)
  })

  it('widens within a group and narrows across groups', () => {
    const filters = filtered({
      availability: ['injured', 'long_term_absent'],
      ownership: ['on_loan'],
    })
    const injuredOnLoan = member({ availability: 'injured', ownership: 'on_loan' })
    const absentOnLoan = member({ availability: 'long_term_absent', ownership: 'on_loan' })
    const injuredOwned = member({ availability: 'injured', ownership: 'owned' })

    expect(matches(filters, injuredOnLoan, context())).toBe(true)
    expect(matches(filters, absentOnLoan, context())).toBe(true)
    expect(matches(filters, injuredOwned, context())).toBe(false)
  })

  it('matches a position in any of the player’s positions', () => {
    const filters = filtered({ positions: ['DM', 'MC'] })
    expect(matches(filters, member({}, ['DC', 'DM']), context())).toBe(true)
    expect(matches(filters, member({}, ['DC']), context())).toBe(false)
  })

  it('takes current ability as at least the stars, on the same scale', () => {
    const filters = filtered({ currentAbility: { stars: 2.5, scale: 'first_team' } })
    const at = (stars: number, scale: Player['current_ability_scale']) =>
      matches(
        filters,
        member({ current_ability_stars: stars, current_ability_scale: scale }),
        context(),
      )

    expect(at(2.5, 'first_team')).toBe(true)
    expect(at(3.5, 'first_team')).toBe(true)
    expect(at(2, 'first_team')).toBe(false)
    expect(at(4.5, 'youth')).toBe(false)
  })

  it('takes potential as at least the floor and at least the ceiling', () => {
    const filters = filtered({ potential: { floor: 2, ceiling: 3.5 } })
    const at = (floor: number, ceiling: number) =>
      matches(filters, member({ potential_floor: floor, potential_ceiling: ceiling }), context())

    expect(at(2, 3.5)).toBe(true)
    expect(at(3, 4)).toBe(true)
    expect(at(1.5, 4.5)).toBe(false)
    expect(at(2.5, 3)).toBe(false)
  })

  it('takes a floor with no ceiling as the floor for both', () => {
    const filters = filtered({ potential: { floor: 3, ceiling: null } })
    const at = (floor: number, ceiling: number) =>
      matches(filters, member({ potential_floor: floor, potential_ceiling: ceiling }), context())

    expect(at(3, 3)).toBe(true)
    expect(at(2.5, 4)).toBe(false)
    expect(activeFilters(filters, context()).map((chip) => chip.label)).toEqual([
      'Potential: 3 or more',
    ])
  })

  it('reads registration off the tags, with either unknown counting as unknown', () => {
    const filters = filtered({ registration: ['unknown'] })
    expect(matches(filters, member(), context(['age_unknown']))).toBe(true)
    expect(matches(filters, member(), context(['foreign_unknown']))).toBe(true)
    expect(matches(filters, member(), context(['foreign']))).toBe(false)
    expect(matches(filtered({ registration: ['exempt'] }), member(), context(['exempt']))).toBe(
      true,
    )
  })

  it('finds the unassigned, and contracts ending by the season’s end', () => {
    expect(matches(filtered({ depth: ['unassigned'] }), member(), context([], true))).toBe(true)
    expect(matches(filtered({ depth: ['unassigned'] }), member(), context([], false))).toBe(false)

    const expiring = filtered({ depth: ['expiring'] })
    expect(matches(expiring, member({ contract_expiry: '2026-06-30' }), context())).toBe(true)
    expect(matches(expiring, member({ contract_expiry: '2027-06-30' }), context())).toBe(false)
    expect(matches(expiring, member({ contract_expiry: null }), context())).toBe(false)
  })
})

describe('the active filters', () => {
  it('are one chip per group in use, named for what was picked', () => {
    const filters = filtered({
      positions: ['DC', 'DM'],
      currentAbility: { stars: 2.5, scale: 'first_team' },
      potential: { floor: 3, ceiling: 4 },
      registration: ['foreign'],
      depth: ['unassigned', 'expiring'],
    })
    expect(activeFilters(filters, context()).map((chip) => chip.label)).toEqual([
      'Position: D (C), DM',
      'Current ability: 2.5 FT or more',
      'Potential: 3–4 or more',
      'Registration: Foreign',
      'Depth & contract: Unassigned in 4-4-2, Contract ends 2025/26',
    ])
  })

  it('say “this season” for an expiring contract when the season has no label', () => {
    const [chip] = activeFilters(filtered({ depth: ['expiring'] }), {
      ...context(),
      seasonLabel: null,
    })
    expect(chip).toMatchObject({
      label: 'Depth & contract: Contract ends this season',
      phrase: 'on a contract ending this season',
    })
  })

  it('name a registration pick without its tag hint', () => {
    const filters = filtered({ registration: ['exempt', 'unknown'] })
    expect(activeFilters(filters, context())[0]!.label).toBe('Registration: Exempt, Unknown')
  })

  it('drop a group when it is cleared', () => {
    const filters = filtered({ registration: ['foreign'], ownership: ['owned'] })
    expect(activeFilters(withoutGroup(filters, 'registration'), context())).toEqual([
      { group: 'ownership', label: 'Ownership: Owned', phrase: 'owned' },
    ])
  })
})

describe('the no-matches sentence', () => {
  it('says what nobody is, in plain words', () => {
    const filters = filtered({
      registration: ['foreign'],
      currentAbility: { stars: 2.5, scale: 'first_team' },
      availability: ['injured'],
    })
    expect(nobodyMatches('the squad', activeFilters(filters, context()), '')).toBe(
      'Nobody in the squad is rated 2.5 FT or more, injured and foreign. Remove a filter, or clear them all.',
    )
  })

  it('joins the picks within a group with or, and adds the name searched for', () => {
    const filters = filtered({
      positions: ['DC', 'DM'],
      potential: { floor: 3, ceiling: 4 },
      registration: ['exempt', 'unknown'],
      ownership: ['on_loan', 'loaned_out'],
      depth: ['unassigned', 'expiring'],
    })
    expect(nobodyMatches('Defenders', activeFilters(filters, context()), 'zz')).toBe(
      'Nobody in Defenders is playing D (C), DM, with potential 3–4 or more, ' +
        'exempt or of unknown registration, on loan or loaned out, ' +
        'unassigned in 4-4-2 or on a contract ending 2025/26 and named “zz”. ' +
        'Remove a filter, or clear them all.',
    )
  })
})
