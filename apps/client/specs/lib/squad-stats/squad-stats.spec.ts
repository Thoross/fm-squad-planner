import { describe, expect, it } from 'vite-plus/test'
import {
  ENTITY_SCHEMAS,
  type FormationPosition,
  type Player,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import {
  PLAYING_TIME_CATEGORIES,
  POSITION_GROUPS,
  type SlotCode,
} from '@thoross/fm-squad-planner-shared/catalogue'
import { squadSlice, squadStats, type SquadSlice } from '#lib/squad-stats/squad-stats.ts'
import { id } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

const CLUB = id()

/** A player at `CLUB`: a 24-year-old first-team centre-back on 3 stars, unless told otherwise. */
function member(fields: Partial<Player> = {}, positions: SlotCode[] = []) {
  const player = ENTITY_SCHEMAS.player.parse({
    id: id(),
    club_id: CLUB,
    name: 'A Player',
    age: 24,
    nationality: 'GB-ENG',
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
    ...fields,
  })
  return { player, positions }
}

const slice = (
  players: ReturnType<typeof member>[],
  formation_groups: SquadSlice['formation_groups'] = [],
): SquadSlice => ({ players, formation_groups })

describe('the population', () => {
  it('is the owned and on-loan players, with loaned-out players only counted', () => {
    const stats = squadStats(
      slice([
        member({ ownership: 'owned' }),
        member({ ownership: 'owned', current_ability_scale: 'youth' }),
        member({ ownership: 'on_loan' }),
        member({ ownership: 'loaned_out', age: 30, nationality: 'FR', playing_time: 'backup' }),
      ]),
    )
    expect(stats.headcount).toEqual({
      total: 3,
      first_team: 2,
      youth: 1,
      on_loan: 1,
      loaned_out: 1,
    })
    expect(stats.ability.count + stats.ability.youth_count).toBe(3)
    expect(stats.age.profile.map((row) => row.age)).toEqual([24])
    expect(stats.nationalities.entries).toEqual([{ code: 'GB-ENG', count: 3 }])
    expect(stats.playing_time.unset).toBe(3)
  })

  it('counts injured and absent players', () => {
    const stats = squadStats(
      slice([member({ availability: 'injured' }), member({ availability: 'long_term_absent' })]),
    )
    expect(stats.headcount.total).toBe(2)
  })

  it('is empty for an empty squad', () => {
    const stats = squadStats(slice([]))
    expect(stats.headcount).toEqual({
      total: 0,
      first_team: 0,
      youth: 0,
      on_loan: 0,
      loaned_out: 0,
    })
    expect(stats.ability).toEqual({
      count: 0,
      youth_count: 0,
      current: null,
      floor: null,
      ceiling: null,
    })
    expect(stats.age).toEqual({ average: null, unknown_age: 0, profile: [] })
    expect(stats.nationalities).toEqual({ entries: [], unknown_nationality: 0 })
  })
})

describe('the ability averages', () => {
  it('cover the first-team players, with the youth count beside them', () => {
    const stats = squadStats(
      slice([
        member({ current_ability_stars: 3, potential_floor: 3, potential_ceiling: 4 }),
        member({ current_ability_stars: 4, potential_floor: 4, potential_ceiling: 5 }),
        member({
          current_ability_scale: 'youth',
          current_ability_stars: 5,
          potential_floor: 1,
          potential_ceiling: 5,
        }),
      ]),
    )
    expect(stats.ability).toEqual({
      count: 2,
      youth_count: 1,
      current: 3.5,
      floor: 3.5,
      ceiling: 4.5,
    })
  })
})

describe('age', () => {
  it('averages every known age, youth included, unrounded', () => {
    const stats = squadStats(
      slice([
        member({ age: 18, current_ability_scale: 'youth' }),
        member({ age: 24 }),
        member({ age: 25 }),
        member({ age: null }),
      ]),
    )
    expect(stats.age.average).toBeCloseTo(67 / 3)
    expect(stats.age.unknown_age).toBe(1)
  })

  it('is null when no age is known', () => {
    expect(squadStats(slice([member({ age: null })])).age).toEqual({
      average: null,
      unknown_age: 1,
      profile: [],
    })
  })

  it('profiles each exact age from youngest to oldest, gaps as 0, split by scale', () => {
    const stats = squadStats(
      slice([
        member({ age: 21 }),
        member({ age: 18, current_ability_scale: 'youth' }),
        member({ age: 18 }),
        member({ age: 18, current_ability_scale: 'youth' }),
      ]),
    )
    expect(stats.age.profile).toEqual([
      { age: 18, first_team: 1, youth: 2 },
      { age: 19, first_team: 0, youth: 0 },
      { age: 20, first_team: 0, youth: 0 },
      { age: 21, first_team: 1, youth: 0 },
    ])
  })
})

describe('nationalities', () => {
  it('counts each nation, most first, then by nation name', () => {
    const stats = squadStats(
      slice([
        member({ nationality: 'FR' }),
        member({ nationality: 'BR' }),
        member({ nationality: 'GB-ENG' }),
        member({ nationality: 'FR' }),
        member({ nationality: 'AR' }),
        member({ nationality: null }),
      ]),
    )
    // Argentina, Brazil and England tie on one: by name, not by code.
    expect(stats.nationalities).toEqual({
      entries: [
        { code: 'FR', count: 2 },
        { code: 'AR', count: 1 },
        { code: 'BR', count: 1 },
        { code: 'GB-ENG', count: 1 },
      ],
      unknown_nationality: 1,
    })
  })

  it('orders by name, where name and code disagree', () => {
    // Germany is DE, Spain is ES; Côte d'Ivoire is CI and sorts before both.
    const stats = squadStats(
      slice([
        member({ nationality: 'ES' }),
        member({ nationality: 'DE' }),
        member({ nationality: 'CI' }),
      ]),
    )
    expect(stats.nationalities.entries.map((entry) => entry.code)).toEqual(['CI', 'DE', 'ES'])
  })

  it('has no foreign count', () => {
    const stats = squadStats(slice([member({ counts_as_foreign: true })]))
    expect(Object.keys(stats)).toEqual([
      'headcount',
      'ability',
      'age',
      'nationalities',
      'playing_time',
      'coverage',
    ])
    expect(JSON.stringify(stats)).not.toMatch(/foreign/)
  })
})

describe('playing time', () => {
  it("counts every category in FM's order, zeros included, youth included, and unset", () => {
    const stats = squadStats(
      slice([
        member({ playing_time: 'squad_player' }),
        member({ playing_time: 'star_player' }),
        member({ playing_time: 'squad_player', current_ability_scale: 'youth' }),
        member({ playing_time: null }),
      ]),
    )
    expect(stats.playing_time.entries.map((entry) => entry.category)).toEqual([
      ...PLAYING_TIME_CATEGORIES,
    ])
    const count = (category: string) =>
      stats.playing_time.entries.find((entry) => entry.category === category)!.count
    expect(count('star_player')).toBe(1)
    expect(count('squad_player')).toBe(2)
    expect(count('backup')).toBe(0)
    expect(stats.playing_time.unset).toBe(1)
  })
})

describe('position-group coverage', () => {
  it('lists all 10 groups in catalogue order, even with no players', () => {
    expect(squadStats(slice([])).coverage).toEqual(
      POSITION_GROUPS.map((group) => ({
        group,
        covering: { first_team: 0, youth: 0 },
        natural: { first_team: 0, youth: 0 },
        cover_only: { first_team: 0, youth: 0 },
        in_active_formation: false,
      })),
    )
  })

  it('counts who covers a group and whose best position is in it, split by scale', () => {
    const stats = squadStats(
      slice([
        member({ best_position: 'DC' }, ['DC', 'DCR', 'DR']),
        member({ best_position: 'DR', current_ability_scale: 'youth' }, ['DR', 'DC']),
        member({ best_position: null }, ['DL']),
      ]),
    )
    const group = (name: string) => stats.coverage.find((row) => row.group === name)!
    // Two codes in Centre-Back still count the first player once.
    expect(group('Centre-Back')).toMatchObject({
      covering: { first_team: 1, youth: 1 },
      natural: { first_team: 1, youth: 0 },
    })
    expect(group('Full-Back')).toMatchObject({
      covering: { first_team: 2, youth: 1 },
      natural: { first_team: 0, youth: 1 },
    })
    expect(group('Striker')).toMatchObject({
      covering: { first_team: 0, youth: 0 },
      natural: { first_team: 0, youth: 0 },
    })
  })

  it('counts who covers a group without it being their natural one', () => {
    const stats = squadStats(
      slice([
        // A striker by best position whose positions leave the striker code out.
        member({ best_position: 'ST' }, ['AMC']),
        member({ best_position: 'AMC', current_ability_scale: 'youth' }, ['AMC', 'ST']),
        member({ best_position: 'ST' }, ['ST']),
      ]),
    )
    const group = (name: string) => stats.coverage.find((row) => row.group === name)!
    expect(group('Striker')).toMatchObject({
      natural: { first_team: 2, youth: 0 },
      cover_only: { first_team: 0, youth: 1 },
    })
    expect(group('Attacking Midfield')).toMatchObject({
      natural: { first_team: 0, youth: 1 },
      cover_only: { first_team: 1, youth: 0 },
    })
  })

  it('leaves loaned-out players out of coverage', () => {
    const stats = squadStats(
      slice([member({ ownership: 'loaned_out', best_position: 'GK' }, ['GK'])]),
    )
    expect(stats.coverage[0]).toMatchObject({
      group: 'Goalkeeper',
      covering: { first_team: 0, youth: 0 },
      natural: { first_team: 0, youth: 0 },
    })
  })

  it('marks the groups the active formation uses', () => {
    const stats = squadStats(slice([], ['Goalkeeper', 'Striker']))
    expect(stats.coverage.filter((row) => row.in_active_formation).map((row) => row.group)).toEqual(
      ['Goalkeeper', 'Striker'],
    )
  })
})

describe("a club's squad slice", () => {
  /** A save whose club has a formation of a keeper and a striker, active or not. */
  function withFormation(active: boolean): SaveBundle {
    const save = newSave()
    const club = save.clubs[0]!
    const formationId = id()
    const position = (slot_code: string, position_group: string): FormationPosition =>
      ENTITY_SCHEMAS.formation_position.parse({
        id: id(),
        formation_id: formationId,
        slot_code,
        position_group,
      })
    return {
      ...save,
      clubs: [{ ...club, active_formation_id: active ? formationId : null }],
      formations: [
        ENTITY_SCHEMAS.formation.parse({ id: formationId, club_id: club.id, name: 'A' }),
      ],
      formation_positions: [
        position('GK', 'Goalkeeper'),
        position('STL', 'Striker'),
        position('STR', 'Striker'),
      ],
    }
  }

  it("holds the club's players with their positions", () => {
    const save = newSave()
    const [alan] = save.players
    const elsewhere = { ...save.players[1]!, id: id(), club_id: id() }
    const built = squadSlice(
      {
        ...save,
        players: [...save.players, elsewhere],
        player_positions: [{ player_id: alan!.id, slot_code: 'DC' }],
      },
      save.clubs[0]!.id,
    )
    expect(built.players.map((m) => [m.player.name, m.positions])).toEqual([
      ['Alan Able', ['DC']],
      ['Bob Baker', []],
    ])
  })

  it("holds the active formation's groups, once each", () => {
    const save = withFormation(true)
    expect(squadSlice(save, save.clubs[0]!.id).formation_groups).toEqual(['Goalkeeper', 'Striker'])
  })

  it('holds no groups when the club has no active formation', () => {
    const save = withFormation(false)
    expect(squadSlice(save, save.clubs[0]!.id).formation_groups).toEqual([])
  })

  it('holds nothing for a club the save does not have', () => {
    expect(squadSlice(withFormation(true), id())).toEqual({ players: [], formation_groups: [] })
  })
})
