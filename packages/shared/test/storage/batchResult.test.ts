import { describe, it, expect } from 'vite-plus/test'
import { batch, keeper, persisted } from '../fixtures/storageUtils.js'
import { batchId, ids } from '../fixtures/save.js'
import { batchResultSchema } from '../../src/storage.js'
import { snapshotFor } from '../fixtures/snapshot.js'

describe('BatchResult on the wire', () => {
  it('round-trips each outcome through JSON', () => {
    const save = persisted()
    const outcomes = [
      {
        outcome: 'applied',
        batch_id: batchId,
        revision: 4,
        versions: [{ entity: 'player', id: ids.keeper, version: 2 }],
      },
      {
        outcome: 'conflict',
        batch_id: batchId,
        revision: 5,
        rows: [
          { reason: 'stale', entity: 'player', id: ids.keeper, current: keeper(save) },
          { reason: 'gone', entity: 'season', id: ids.season },
        ],
      },
      {
        outcome: 'invalid',
        batch_id: batchId,
        rejections: [
          {
            entity: 'depth_slot',
            id: ids.slot,
            label: 'A. Keeper',
            index: 0,
            rule: 'rank_gap',
            path: ['rank'],
            message: 'Ranks run from 1 with no gaps.',
          },
        ],
      },
    ]
    for (const outcome of outcomes) {
      const wire = JSON.parse(JSON.stringify(outcome))
      expect(batchResultSchema.parse(wire)).toEqual(outcome)
    }
  })

  it('checks a stale row’s current value against its own entity', () => {
    const wire = {
      outcome: 'conflict',
      batch_id: batchId,
      revision: 5,
      rows: [{ reason: 'stale', entity: 'player', id: ids.keeper, current: { id: ids.keeper } }],
    }
    expect(batchResultSchema.safeParse(wire).success).toBe(false)
  })

  it('survives structuredClone unchanged — it is JSON-plain', () => {
    const save = persisted()
    const b = batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK'] }], {
      snapshot: snapshotFor([ids.keeper]),
    })
    expect(structuredClone(b)).toEqual(b)
  })
})
