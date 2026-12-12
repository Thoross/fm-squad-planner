import {
  ENTITY_SCHEMAS,
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import {
  advanceDefaults,
  advanceSeason,
  lapsedContracts,
  nextLabel,
  type AdvanceInput,
} from '#lib/season/advance.ts'

import { applied } from './testing/advanced'
import { id, player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'

const club = (save: SaveBundle) => save.clubs[0]
const season = (save: SaveBundle) => save.seasons[0]

function input(save: SaveBundle, change: Partial<AdvanceInput> = {}): AdvanceInput {
  return { ...advanceDefaults(save, club(save).id), ...change }
}

const NOW = new Date('2027-07-01T09:00:00.000Z')
const mint = (seasonId = id()) => ({ seasonId, batchId: id(), now: NOW })

describe('the next season label', () => {
  it.each([
    ['2026/27', '2027/28'],
    ['2099/00', '2100/01'],
    ['2026-27', '2027-28'],
    ['2027', '2028'],
    ['2026/2027', '2027/2028'],
    ['Season 3', 'Season 3'],
  ])('follows %s with %s', (label, next) => {
    expect(nextLabel(label)).toBe(next)
  })
})

describe('Advance Season defaults', () => {
  it('follow the previous season: next label, the same dates a year on, its league and budget', () => {
    const save = newSave()
    Object.assign(season(save), {
      league_name: 'Premier League',
      wage_budget: 1_200_000,
      wage_budget_period: 'per_week',
      squad_max: 25,
    })

    expect(advanceDefaults(save, club(save).id)).toEqual({
      club_id: club(save).id,
      label: '2027/28',
      start_date: '2027-07-01',
      end_date: '2028-06-30',
      league_name: 'Premier League',
      wage_budget: 1_200_000,
      wage_budget_period: 'per_week',
      rules: {
        squad_max: 25,
        foreign_player_max: null,
        homegrown_club_min: null,
        homegrown_nation_min: null,
        loaned_in_max: null,
        loaned_out_max: null,
        counts_u21: true,
        counts_u18: true,
        counts_youth_contract: true,
        counts_amateur_contract: true,
        counts_loaned_out: true,
      },
    })
  })

  it('keep the length of a season longer than a year by moving it on by whole years', () => {
    const save = newSave()
    Object.assign(season(save), { start_date: '2026-01-01', end_date: '2027-12-31' })

    const defaults = advanceDefaults(save, club(save).id)

    expect([defaults.start_date, defaults.end_date]).toEqual(['2028-01-01', '2029-12-31'])
  })

  it('move 29 February to the 28th in a year without one', () => {
    const save = newSave()
    Object.assign(season(save), { start_date: '2027-03-01', end_date: '2028-02-29' })

    expect(advanceDefaults(save, club(save).id).end_date).toBe('2029-02-28')
  })

  it('start from the club league and a year from tenure when the club has no season', () => {
    const save = newSave()
    Object.assign(club(save), { active_season_id: null, league_name: 'Championship' })
    save.seasons = []

    expect(advanceDefaults(save, club(save).id)).toEqual({
      club_id: club(save).id,
      label: '',
      start_date: '2026-07-01',
      end_date: '2027-06-30',
      league_name: 'Championship',
      wage_budget: null,
      wage_budget_period: null,
      rules: {
        squad_max: null,
        foreign_player_max: null,
        homegrown_club_min: null,
        homegrown_nation_min: null,
        loaned_in_max: null,
        loaned_out_max: null,
        counts_u21: true,
        counts_u18: true,
        counts_youth_contract: true,
        counts_amateur_contract: true,
        counts_loaned_out: true,
      },
    })
  })
})

describe('advanceSeason', () => {
  it('creates the season, moves the pointer and ages every player with an age', () => {
    const save = storedSave()
    save.players[1].age = null
    const before = structuredClone(save)
    const seasonId = id()

    const batch = advanceSeason(save, input(save), mint(seasonId))
    const after = applied(save, batch)

    expect(save).toEqual(before)
    expect(after.seasons.map((s) => s.label)).toEqual(['2026/27', '2027/28'])
    expect(after.seasons[1]).toMatchObject({
      id: seasonId,
      club_id: club(save).id,
      start_date: '2027-07-01',
      end_date: '2028-06-30',
    })
    expect(club(after).active_season_id).toBe(seasonId)
    expect(after.players.map((p) => p.age)).toEqual([25, null])
  })

  it('carries the previous season’s limits and toggles, and the answers given', () => {
    const save = storedSave()
    Object.assign(season(save), { squad_max: 25, foreign_player_max: 4, counts_u21: true })

    const batch = advanceSeason(
      save,
      input(save, {
        league_name: 'Championship',
        wage_budget: 500,
        wage_budget_period: 'per_annum',
      }),
      mint(),
    )
    const created = applied(save, batch).seasons[1]

    expect(created).toMatchObject({
      squad_max: 25,
      foreign_player_max: 4,
      counts_u21: true,
      league_name: 'Championship',
      wage_budget: 500,
      wage_budget_period: 'per_annum',
    })
  })

  it('takes the registration limits and toggles given', () => {
    const save = storedSave()
    const defaults = advanceDefaults(save, club(save).id)

    const batch = advanceSeason(
      save,
      { ...defaults, rules: { ...defaults.rules, squad_max: 23, counts_u21: true } },
      mint(),
    )

    expect(applied(save, batch).seasons[1]).toMatchObject({ squad_max: 23, counts_u21: true })
  })

  it('creates a season from the package defaults for a club that has none', () => {
    const save = storedSave()
    club(save).active_season_id = null
    save.seasons = []

    const batch = advanceSeason(save, input(save, { label: '2026/27' }), mint())

    expect(batch.snapshot?.previous_season_id).toBeNull()
    expect(applied(save, batch).seasons[0]).toMatchObject({ label: '2026/27', squad_max: null })
  })

  it('attaches the Snapshot naming the club, both seasons and the aged players', () => {
    const save = storedSave()
    const seasonId = id()

    const batch = advanceSeason(save, input(save), mint(seasonId))

    expect(batch.snapshot).toEqual({
      kind: 'advance_season',
      club_id: club(save).id,
      previous_season_id: season(save).id,
      created_season_id: seasonId,
      aged_player_ids: save.players.map((p) => p.id),
      taken_at: '2027-07-01T09:00:00.000Z',
    })
    expect(batch.consume_snapshot).toBeUndefined()
  })

  it('ages only the club’s players, and leaves a player at the oldest age as they are', () => {
    const save = storedSave()
    save.players[0].age = 50
    const other = { ...ENTITY_SCHEMAS.club.parse({ ...club(save), id: id() }), version: 1 }
    save.clubs.push(other)
    save.players.push({ ...player(other.id, 'Elsewhere'), version: 1 })

    const batch = advanceSeason(save, input(save), mint())
    const after = applied(save, batch)

    expect(after.players.map((p) => p.age)).toEqual([50, 25, 24])
    expect(batch.snapshot?.aged_player_ids).toEqual([save.players[1].id])
  })

  it('leaves transfer plans and lapsed contracts alone: nobody is removed', () => {
    const save = storedSave()
    save.transfer_plans.push({ id: id(), season_id: season(save).id, notes: null, version: 1 })
    save.players[0].contract_expiry = '2027-06-30'

    const batch = advanceSeason(save, input(save), mint())
    const after = applied(save, batch)

    expect(batch.writes.some((w) => w.entity.startsWith('transfer_plan'))).toBe(false)
    expect(after.transfer_plans).toEqual(save.transfer_plans)
    expect(after.players).toHaveLength(2)
    expect(after.players[0].contract_expiry).toBe('2027-06-30')
  })

  it('passes the package’s validators, before and after', () => {
    const save = storedSave()

    const batch = advanceSeason(save, input(save), mint())

    expect(validateBatch(batch).ok).toBe(true)
    expect(validateSaveAfterBatch(batch, applied(save, batch))).toEqual([])
  })

  it('is refused by the validators when the new season overlaps the last', () => {
    const save = storedSave()

    const batch = advanceSeason(save, input(save, { start_date: '2027-06-01' }), mint())

    expect(validateSaveAfterBatch(batch, applied(save, batch))).not.toEqual([])
  })

  it('mints its own ids and stamp by default', () => {
    const save = storedSave()

    const first = advanceSeason(save, input(save))
    const second = advanceSeason(save, input(save))

    expect(first.batch_id).not.toBe(second.batch_id)
    expect(first.snapshot?.created_season_id).not.toBe(second.snapshot?.created_season_id)
    expect(Date.parse(first.snapshot!.taken_at)).not.toBeNaN()
  })

  it('survives a structuredClone round trip unchanged', () => {
    const save = storedSave()
    const batch: Batch = advanceSeason(save, input(save), mint())

    expect(structuredClone(batch)).toEqual(batch)
  })
})

describe('lapsed contracts', () => {
  it('are the club’s players whose contract ends before the season starts', () => {
    const save = newSave()
    save.players[0].contract_expiry = '2027-06-30'
    save.players[1].contract_expiry = '2027-07-01'
    const other = id()
    save.players.push({ ...player(other, 'Elsewhere'), contract_expiry: '2020-01-01' })
    save.players.push({ ...player(club(save).id, 'Open-ended') })

    expect(lapsedContracts(save, club(save).id, '2027-07-01').map((p) => p.name)).toEqual([
      'Alan Able',
    ])
  })
})
