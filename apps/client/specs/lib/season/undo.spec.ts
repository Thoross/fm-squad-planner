import {
  validateBatch,
  validateSaveAfterBatch,
  type SaveBundle,
  type Snapshot,
} from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import {
  makesMoot,
  replaceText,
  returnText,
  undoAdvance,
  undoLabel,
  undoRemovals,
  undoText,
} from '#lib/season/undo.ts'
import { uploadText } from '#lib/season/undo-summary.ts'
import { season as seasonRow } from '../storage/testing/fixtures'
import { applied } from './testing/advanced'
import { id, player } from '#specs/fixtures/utils.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'

/** A stored save advanced once, as the store leaves it, and its snapshot. */
function advanced(save: SaveBundle = storedSave()): { save: SaveBundle; snapshot: Snapshot } {
  const batch = advanceSeason(save, advanceDefaults(save, save.clubs[0].id))
  return { save: applied(save, batch), snapshot: batch.snapshot! }
}

function plan(save: SaveBundle, seasonId: string, sales: string[], targets: (string | null)[]) {
  const planId = id()
  save.transfer_plans.push({ id: planId, season_id: seasonId, notes: null, version: 1 })
  for (const playerId of sales) {
    save.transfer_plan_sales.push({
      id: id(),
      plan_id: planId,
      player_id: playerId,
      priority: 'medium',
      notes: null,
      version: 1,
    })
  }
  for (const name of targets) {
    save.transfer_plan_targets.push({
      id: id(),
      plan_id: planId,
      name,
      position_group: name === null ? 'Centre-Back' : null,
      in_possession_role: null,
      priority: 'medium',
      notes: null,
      expected_wage_amount: null,
      expected_wage_period: null,
      signed_at: null,
      signed_player_id: null,
      version: 1,
    })
  }
}

describe('undoAdvance', () => {
  it('removes the created season, points the club back and counts ages back', () => {
    const before = storedSave()
    const { save, snapshot } = advanced(before)

    const batch = undoAdvance(save, snapshot)
    const after = applied(save, batch)

    expect(after.seasons.map((s) => s.id)).toEqual([before.seasons[0].id])
    expect(after.clubs[0].active_season_id).toBe(before.seasons[0].id)
    expect(after.players.map((p) => p.age)).toEqual([24, 24])
    expect(batch.consume_snapshot).toBe(true)
    expect(batch.snapshot).toBeUndefined()
  })

  it('removes the created season’s transfer plan with its sales and targets', () => {
    const { save, snapshot } = advanced()
    plan(save, snapshot.created_season_id, [save.players[0].id], ['Target One'])
    const kept = save.seasons[0].id
    plan(save, kept, [], ['Kept Target'])

    const after = applied(save, undoAdvance(save, snapshot))

    expect(after.transfer_plans.map((p) => p.season_id)).toEqual([kept])
    expect(after.transfer_plan_sales).toEqual([])
    expect(after.transfer_plan_targets.map((t) => t.name)).toEqual(['Kept Target'])
    expect(after.players).toHaveLength(2)
  })

  it('keeps an age corrected since the advance, counting back from it, and clamps at 14', () => {
    const { save, snapshot } = advanced()
    save.players[0].age = 30
    save.players[1].age = 14

    const after = applied(save, undoAdvance(save, snapshot))

    expect(after.players.map((p) => p.age)).toEqual([29, 14])
  })

  it('leaves players added since, players with no age, and deleted players alone', () => {
    const { save, snapshot } = advanced()
    save.players[0].age = null
    save.players.splice(1, 1)
    save.players.push({ ...player(save.clubs[0].id, 'New Signing'), version: 1 })

    const batch = undoAdvance(save, snapshot)

    expect(batch.writes.filter((w) => w.entity === 'player')).toEqual([])
    expect(applied(save, batch).players.map((p) => p.age)).toEqual([null, 24])
  })

  it('keeps edits made since to other rows', () => {
    const { save, snapshot } = advanced()
    save.players[0].name = 'Renamed'
    save.clubs[0].name = 'Renamed United'

    const after = applied(save, undoAdvance(save, snapshot))

    expect(after.players[0].name).toBe('Renamed')
    expect(after.clubs[0].name).toBe('Renamed United')
  })

  it('falls back to the latest remaining season when the previous one was deleted', () => {
    const { save, snapshot } = advanced()
    const clubId = save.clubs[0].id
    const older = { ...seasonRow(clubId, 2024), version: 1 }
    const later = { ...seasonRow(clubId, 2025), version: 1 }
    save.seasons = save.seasons.filter((s) => s.id !== snapshot.previous_season_id)
    save.seasons.push(later, older)

    const after = applied(save, undoAdvance(save, snapshot))

    expect(after.clubs[0].active_season_id).toBe(later.id)
  })

  it('puts a club that had no season back to none, whatever was added since', () => {
    const before = storedSave()
    before.clubs[0].active_season_id = null
    before.seasons = []
    const batch = advanceSeason(before, {
      ...advanceDefaults(before, before.clubs[0].id),
      label: '2026/27',
    })
    const save = applied(before, batch)
    save.seasons.push({ ...seasonRow(save.clubs[0].id, 2024), version: 1 })

    const after = applied(save, undoAdvance(save, batch.snapshot!))

    expect(after.clubs[0].active_season_id).toBeNull()
  })

  it('points the club at no season when none is left', () => {
    const { save, snapshot } = advanced()
    save.seasons = save.seasons.filter((s) => s.id !== snapshot.previous_season_id)

    const after = applied(save, undoAdvance(save, snapshot))

    expect(after.seasons).toEqual([])
    expect(after.clubs[0].active_season_id).toBeNull()
  })

  it('only drops the undo once its club or season is gone', () => {
    const { save, snapshot } = advanced()
    const noSeason = { ...save, seasons: save.seasons.slice(0, 1) }
    const noClub = { ...save, clubs: [] }

    expect(undoAdvance(noSeason, snapshot).writes).toEqual([])
    expect(undoAdvance(noClub, snapshot)).toMatchObject({ writes: [], consume_snapshot: true })
  })

  it('passes the package’s validators, before and after', () => {
    const { save, snapshot } = advanced()
    plan(save, snapshot.created_season_id, [save.players[0].id], [null])

    const batch = undoAdvance(save, snapshot)

    expect(validateBatch(batch).ok).toBe(true)
    expect(validateSaveAfterBatch(batch, applied(save, batch))).toEqual([])
  })

  it('survives a structuredClone round trip unchanged', () => {
    const { save, snapshot } = advanced()
    plan(save, snapshot.created_season_id, [save.players[0].id], ['Target'])
    const batch = undoAdvance(save, snapshot, { batchId: id() })

    expect(structuredClone(batch)).toEqual(batch)
  })
})

describe('the undo confirm', () => {
  it('names what the undo batch removes, read from the batch', () => {
    const { save, snapshot } = advanced()
    plan(
      save,
      snapshot.created_season_id,
      [save.players[0].id, save.players[1].id],
      ['Target One', null],
    )

    const removals = undoRemovals(save, undoAdvance(save, snapshot))

    expect(removals.season?.label).toBe('2027/28')
    expect(removals.sales.map((s) => s.player_id)).toEqual(save.players.map((p) => p.id))
    expect(undoText(save, removals)).toBe(
      'This removes 2027/28 and its transfer plan: 2 players to sell (Alan Able, Bob Baker) and 2 targets (Target One, Centre-Back).',
    )
  })

  it('says one of each, and a season with no plan', () => {
    const { save, snapshot } = advanced()
    expect(undoText(save, undoRemovals(save, undoAdvance(save, snapshot)))).toBe(
      'This removes 2027/28.',
    )

    plan(save, snapshot.created_season_id, [save.players[0].id], ['Target One'])
    expect(undoText(save, undoRemovals(save, undoAdvance(save, snapshot)))).toBe(
      'This removes 2027/28 and its transfer plan: 1 player to sell (Alan Able) and 1 target (Target One).',
    )
  })

  it('names an empty plan, and a plan with only one list', () => {
    const { save, snapshot } = advanced()
    plan(save, snapshot.created_season_id, [], [])
    expect(undoText(save, undoRemovals(save, undoAdvance(save, snapshot)))).toBe(
      'This removes 2027/28 and its empty transfer plan.',
    )

    save.transfer_plans = []
    plan(save, snapshot.created_season_id, [], ['Target One'])
    expect(undoText(save, undoRemovals(save, undoAdvance(save, snapshot)))).toBe(
      'This removes 2027/28 and its transfer plan: 1 target (Target One).',
    )
  })

  it('removes nothing once the season is gone', () => {
    const { save, snapshot } = advanced()
    const gone = { ...save, seasons: save.seasons.slice(0, 1) }

    const removals = undoRemovals(gone, undoAdvance(gone, snapshot))

    expect(removals).toEqual({ season: null, plan: false, sales: [], targets: [] })
    expect(undoText(gone, removals)).toBe('This removes nothing.')
  })
})

describe('the undo’s subject', () => {
  it('is read from the live club and season rows', () => {
    const { save, snapshot } = advanced()
    save.clubs[0].name = 'Club A'

    expect(undoLabel(save, snapshot)).toBe('2027/28')
    expect(replaceText(save, snapshot)).toBe('This replaces the undo for Club A → 2027/28')
    expect(uploadText(save, snapshot)).toBe(
      'Your undo for Club A → 2027/28 won’t carry over to your account',
    )

    save.seasons[1].label = '2027-28'
    expect(undoLabel(save, snapshot)).toBe('2027-28')
  })

  it('is nothing once the club or the season is gone', () => {
    const { save, snapshot } = advanced()

    expect(undoLabel({ ...save, clubs: [] }, snapshot)).toBeNull()
    expect(undoLabel({ ...save, seasons: [] }, snapshot)).toBeNull()
    expect(replaceText({ ...save, seasons: [] }, snapshot)).toBeNull()
    expect(uploadText({ ...save, seasons: [] }, snapshot)).toBeNull()
    expect(undoLabel(save, null)).toBeNull()
  })
})

describe('whether an edit makes the undo moot', () => {
  it('is so when it deletes the snapshot’s club or created season', () => {
    const { save, snapshot } = advanced()
    const del = (entity: 'club' | 'season' | 'player', rowId: string) => [
      { op: 'delete' as const, entity, id: rowId, version: 1 },
    ]

    expect(makesMoot(del('season', snapshot.created_season_id), snapshot)).toBe(true)
    expect(makesMoot(del('club', snapshot.club_id), snapshot)).toBe(true)
    expect(makesMoot(del('season', save.seasons[0].id), snapshot)).toBe(false)
    expect(makesMoot(del('player', save.players[0].id), snapshot)).toBe(false)
    expect(makesMoot(del('club', snapshot.club_id), null)).toBe(false)
  })
})

describe('where the undo points the club back', () => {
  it('names the season, or says none is left', () => {
    const { save, snapshot } = advanced()

    expect(returnText(save, undoAdvance(save, snapshot))).toBe(
      'Test United goes back to 2026/27 and ages count back by one. Changes made since are kept.',
    )

    const alone = { ...save, seasons: save.seasons.slice(1) }
    expect(returnText(alone, undoAdvance(alone, snapshot))).toBe(
      'Test United is left with no season and ages count back by one. Changes made since are kept.',
    )
  })

  it('says nothing else changes once the undo is moot', () => {
    const { save, snapshot } = advanced()
    const gone = { ...save, clubs: [] }

    expect(returnText(gone, undoAdvance(gone, snapshot))).toBe('Nothing else changes.')
  })
})
