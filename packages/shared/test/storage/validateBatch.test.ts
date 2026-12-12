import { describe, it, expect } from 'vite-plus/test'
import { batch, keeper, persisted, persistedRow } from '../fixtures/storageUtils.js'
import { validateBatch } from '../../src/storage.js'
import { batchId, ids } from '../fixtures/save.js'
import { snapshotFor } from '../fixtures/snapshot.js'

describe('validateBatch — Group A for a batch', () => {
  it('preserves the instruction to consume an undo snapshot', () => {
    const input = batch([{ op: 'update', entity: 'player', row: keeper(persisted()) }], {
      consume_snapshot: true,
    })
    expect(validateBatch(input)).toMatchObject({ ok: true, value: { consume_snapshot: true } })
  })

  it('reports an update without an id or version at its write index', () => {
    const { id: _id, version: _version, ...row } = keeper(persisted())
    const result = validateBatch({
      batch_id: batchId,
      writes: [{ op: 'update', entity: 'player', row }],
    })
    expect(result.rejections).toMatchObject([
      { entity: 'player', id: null, index: 0, path: ['version'] },
      { entity: 'player', id: null, index: 0, path: ['id'] },
    ])
  })

  it('accepts a well-formed update and applies the row’s defaults', () => {
    const save = persisted()
    const row = { ...keeper(save), name: 'B. Keeper' }
    const result = validateBatch(batch([{ op: 'update', entity: 'player', row }]))
    expect(result.ok).toBe(true)
  })

  it('refuses a create that carries a version, and an update that does not', () => {
    const save = persisted()
    const { version: _drop, ...unversioned } = keeper(save)
    const result = validateBatch(
      batch([
        { op: 'create', entity: 'player', row: keeper(save) },
        { op: 'update', entity: 'player', row: { ...unversioned, id: ids.defender } as never },
      ]),
    )
    expect(result.ok).toBe(false)
    expect(result.rejections.map((r) => [r.index, r.path])).toEqual([
      [0, ['version']],
      [1, ['version']],
    ])
  })

  it('refuses a save create or delete — those are createSave and deleteSave', () => {
    const save = persisted()
    expect(
      validateBatch(batch([{ op: 'create', entity: 'save', row: save.save } as never])).ok,
    ).toBe(false)
    expect(
      validateBatch(batch([{ op: 'delete', entity: 'save', id: ids.save, version: 1 } as never]))
        .ok,
    ).toBe(false)
  })

  it('refuses a row written twice in one batch', () => {
    const save = persisted()
    const result = validateBatch(
      batch([
        { op: 'update', entity: 'player', row: keeper(save) },
        { op: 'delete', entity: 'player', id: ids.keeper, version: 1 },
      ]),
    )
    expect(result.rejections.map((r) => r.rule)).toEqual(['duplicate'])
  })

  it('runs every row through its entity’s Group A rules', () => {
    const save = persisted()
    const result = validateBatch(
      batch([
        { op: 'update', entity: 'player', row: { ...keeper(save), current_ability_stars: 3.2 } },
      ]),
    )
    expect(result.rejections[0]).toMatchObject({ entity: 'player', rule: 'shape', index: 0 })
  })

  it('refuses an update that lowers potential under the stored current ability', () => {
    // An update carries the whole row, so the field it leaves alone is the
    // stored one — and the pair is judged together (client ADR 0016 §8).
    const save = persisted()
    const stored = keeper(save)
    expect(stored.current_ability_scale).toBe('first_team')
    const lowered = {
      ...stored,
      potential_floor: stored.current_ability_stars - 1,
      potential_ceiling: stored.current_ability_stars - 0.5,
    }
    const result = validateBatch(batch([{ op: 'update', entity: 'player', row: lowered }]))
    expect(result.rejections).toMatchObject([
      { entity: 'player', rule: 'ca_above_potential', index: 0, path: ['current_ability_stars'] },
    ])
  })

  it('refuses moving a Cup Goalkeeper off GK until the same write changes playing time', () => {
    // The stored playing time is judged against the new best position.
    const save = persisted()
    const stored = {
      ...keeper(save),
      best_position: 'GK',
      playing_time: 'cup_goalkeeper' as const,
    }
    const moved = validateBatch(
      batch([{ op: 'update', entity: 'player', row: { ...stored, best_position: 'DC' } }]),
    )
    expect(moved.rejections).toMatchObject([
      { entity: 'player', rule: 'playing_time_not_for_position', index: 0, path: ['playing_time'] },
    ])
    const both = validateBatch(
      batch([
        {
          op: 'update',
          entity: 'player',
          row: { ...stored, best_position: 'DC', playing_time: 'squad_player' },
        },
      ]),
    )
    expect(both.ok).toBe(true)
  })

  it('takes a player’s position set as slot codes, checked against the catalogue', () => {
    const save = persisted()
    const ok = validateBatch(
      batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK'] }]),
    )
    expect(ok.ok && ok.value.writes[0]).toMatchObject({ positions: ['GK'] })

    const bad = validateBatch(
      batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK', 'GK', 'XX'] }]),
    )
    expect(bad.rejections.map((r) => r.rule).sort()).toEqual(['duplicate', 'slot_code_unknown'])
  })

  it('refuses a position set on anything but a player', () => {
    const save = persisted()
    const result = validateBatch(
      batch([
        {
          op: 'update',
          entity: 'club',
          row: persistedRow(save.clubs[0]!),
          positions: ['GK'],
        } as never,
      ]),
    )
    expect(result.rejections[0]).toMatchObject({ rule: 'shape', path: ['positions'] })
  })

  it('refuses an empty batch and a batch with unknown fields', () => {
    expect(validateBatch(batch([])).ok).toBe(false)
    expect(validateBatch({ ...batch([]), consume_snapshots: true }).ok).toBe(false)
  })

  it('refuses a batch that both takes and consumes a snapshot', () => {
    const save = persisted()
    const result = validateBatch(
      batch([{ op: 'update', entity: 'player', row: keeper(save) }], {
        snapshot: snapshotFor([]),
        consume_snapshot: true,
      }),
    )
    expect(result.rejections.map((r) => r.entity)).toEqual(['batch'])
  })
})
