import { describe, it, expect, vi } from 'vite-plus/test'
import { snapshotFor } from '../fixtures/snapshot.js'
import {
  snapshotSchema,
  validateBatch,
  validateSaveAfterBatch,
  type Batch,
} from '../../src/storage.js'
import { ids, newSeason } from '../fixtures/save.js'
import type { SaveBundle } from '../../src/entities.js'
import { batch, keeper, persisted, persistedRow } from '../fixtures/storageUtils.js'

describe('the snapshot', () => {
  it('is a small record with no ages and no label', () => {
    expect(snapshotSchema.safeParse(snapshotFor([ids.keeper])).success).toBe(true)
    expect(snapshotSchema.safeParse({ ...snapshotFor([]), previous_season_id: null }).success).toBe(
      true,
    )
  })

  it('refuses a player aged twice, and a season that is both left and created', () => {
    expect(snapshotSchema.safeParse(snapshotFor([ids.keeper, ids.keeper])).success).toBe(false)
    expect(
      snapshotSchema.safeParse({ ...snapshotFor([]), previous_season_id: newSeason }).success,
    ).toBe(false)
  })

  describe('Group B, against the save the batch leaves', () => {
    /** Advance Season, crudely: a new season, the pointer moved, the keeper aged. */
    function advance(): { batch: Batch; after: SaveBundle } {
      const before = persisted()
      const season = {
        ...before.seasons[0]!,
        id: newSeason,
        label: '2027/28',
        start_date: '2027-07-01',
        end_date: '2028-06-30',
      }
      const { version: _v, ...created } = season
      const club = persistedRow({ ...before.clubs[0]!, active_season_id: newSeason })
      const aged = { ...keeper(before), age: (keeper(before).age ?? 20) + 1 }
      const advanceBatch = batch(
        [
          { op: 'create', entity: 'season', row: created },
          { op: 'update', entity: 'club', row: club },
          { op: 'update', entity: 'player', row: aged },
        ],
        { snapshot: snapshotFor([ids.keeper]) },
      )
      const after = persisted()
      after.seasons.push(season)
      after.clubs[0] = club
      return { batch: advanceBatch, after }
    }

    it('passes a sound Advance Season', () => {
      const { batch: b, after } = advance()
      expect(validateBatch(b).ok).toBe(true)
      expect(validateSaveAfterBatch(b, after)).toEqual([])
    })

    it('reports a malformed undo record on the batch', () => {
      const { batch: b } = advance()
      const result = validateBatch({ ...b, snapshot: { ...b.snapshot!, taken_at: 'tomorrow' } })
      expect(result).toMatchObject({
        ok: false,
        rejections: [{ entity: 'snapshot', rule: 'shape', path: ['taken_at'] }],
      })
    })

    it('refuses a created_season_id the same batch does not create', () => {
      const { batch: b, after } = advance()
      const withoutCreate = { ...b, writes: b.writes.slice(1) }
      expect(validateSaveAfterBatch(withoutCreate, after)[0]).toMatchObject({
        entity: 'snapshot',
        path: ['created_season_id'],
      })
    })

    it('refuses an aged player who is not in the save', () => {
      const { batch: b, after } = advance()
      const ghost = '00000000-0000-4000-8000-0000000000d1'
      const found = validateSaveAfterBatch(
        { ...b, snapshot: { ...b.snapshot!, aged_player_ids: [ghost] } },
        after,
      )
      expect(found.map((r) => r.path)).toEqual([['aged_player_ids', 0]])
    })

    it('refuses an undo record for a club that is not in the save', () => {
      const { batch: b, after } = advance()
      const found = validateSaveAfterBatch(
        { ...b, snapshot: { ...b.snapshot!, club_id: ids.otherClub } },
        after,
      )
      expect(found).toContainEqual(
        expect.objectContaining({ entity: 'snapshot', rule: 'missing_parent', path: ['club_id'] }),
      )
    })

    it('refuses an undo record when the batch creates a season for another club', () => {
      const { batch: b, after } = advance()
      after.clubs.push({
        ...after.clubs[0]!,
        id: ids.otherClub,
        name: 'Elsewhere FC',
        active_season_id: null,
        active_formation_id: null,
      })
      const found = validateSaveAfterBatch(
        { ...b, snapshot: { ...b.snapshot!, club_id: ids.otherClub } },
        after,
      )
      expect(found).toMatchObject([
        { entity: 'snapshot', rule: 'wrong_club', path: ['created_season_id'] },
      ])
    })

    it('also runs every save-wide invariant', () => {
      const { batch: b, after } = advance()
      after.depth_slots[0]!.rank = 2
      expect(validateSaveAfterBatch(b, after).map((r) => r.rule)).toEqual(['rank_gap'])
    })
  })
})
