import { describe, it, expect } from 'vite-plus/test'
import { batch, keeper, persisted, persistedRow } from '../fixtures/storageUtils.js'
import { bundleLookup, checkBatchVersions, type Batch } from '../../src/storage.js'
import type { SaveBundle } from '../../src/entities.js'
import { ids } from '../fixtures/save.js'

describe('checkBatchVersions — server ADR 0006’s table, cell by cell', () => {
  const fresh = '00000000-0000-4000-8000-0000000000e1'

  function check(write: Batch['writes'][number], mutate?: (save: SaveBundle) => void) {
    const save = persisted()
    mutate?.(save)
    return checkBatchVersions(batch([write]), bundleLookup(save))
  }

  describe('create', () => {
    it('row missing → inserted at version 1', () => {
      const { version: _v, ...row } = { ...keeper(persisted()), id: fresh }
      expect(check({ op: 'create', entity: 'player', row })).toEqual({
        ok: true,
        versions: [{ entity: 'player', id: fresh, version: 1 }],
      })
    })

    it('row exists → stale, with the current row', () => {
      const { version: _v, ...row } = keeper(persisted())
      const result = check({ op: 'create', entity: 'player', row })
      expect(result).toMatchObject({
        ok: false,
        rows: [{ reason: 'stale', entity: 'player', id: ids.keeper, current: { version: 1 } }],
      })
    })
  })

  describe('update', () => {
    it('row at base → applied at version + 1', () => {
      expect(check({ op: 'update', entity: 'player', row: keeper(persisted()) })).toEqual({
        ok: true,
        versions: [{ entity: 'player', id: ids.keeper, version: 2 }],
      })
    })

    it('row at another version → stale, with the current row', () => {
      const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
        Object.assign(keeper(save), { version: 4, name: 'Changed Elsewhere' })
      })
      expect(result).toMatchObject({
        ok: false,
        rows: [{ reason: 'stale', current: { version: 4, name: 'Changed Elsewhere' } }],
      })
    })

    it('row missing → gone, never re-inserted', () => {
      const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
        save.players = save.players.filter((player) => player.id !== ids.keeper)
      })
      expect(result).toEqual({
        ok: false,
        rows: [{ reason: 'gone', entity: 'player', id: ids.keeper }],
      })
    })

    it('covers the save row too', () => {
      const save = persisted()
      expect(check({ op: 'update', entity: 'save', row: persistedRow(save.save) })).toMatchObject({
        ok: true,
      })
    })
  })

  describe('delete', () => {
    it('row at base → deleted, and lists no new version', () => {
      expect(check({ op: 'delete', entity: 'player', id: ids.keeper, version: 1 })).toEqual({
        ok: true,
        versions: [],
      })
    })

    it('row at another version → stale', () => {
      expect(check({ op: 'delete', entity: 'player', id: ids.keeper, version: 9 })).toMatchObject({
        ok: false,
        rows: [{ reason: 'stale' }],
      })
    })

    it('row missing → success, idempotently', () => {
      expect(check({ op: 'delete', entity: 'player', id: fresh, version: 1 })).toEqual({
        ok: true,
        versions: [],
      })
    })
  })

  it('refuses the whole batch and reports every refused row, not the first', () => {
    const save = persisted()
    const result = checkBatchVersions(
      batch([
        { op: 'update', entity: 'club', row: persistedRow(save.clubs[0]!) },
        { op: 'update', entity: 'player', row: { ...keeper(save), version: 3 } },
        { op: 'delete', entity: 'season', id: ids.season, version: 2 },
      ]),
      bundleLookup(save),
    )
    expect(result.ok).toBe(false)
    expect(!result.ok && result.rows.map((row) => row.entity)).toEqual(['player', 'season'])
  })

  it('treats a stored row with no version as unwritable rather than as missing', () => {
    const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
      delete (keeper(save) as { version?: number }).version
    })
    expect(result).toMatchObject({ ok: false, rows: [{ reason: 'stale' }] })
  })
})
