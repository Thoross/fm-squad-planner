import { describe, it, expect } from 'vite-plus/test'
import { validateBatch, validateSaveAfterBatch, type Batch } from '../../src/storage.js'
import type { SaveBundle } from '../../src/entities.js'
import { batch, persisted, persistedRow } from '../fixtures/storageUtils.js'
import { ids, outfieldPositionIds } from '../fixtures/save.js'

describe('formation_size, judged on the end state (client ADR 0019 §5)', () => {
  /** Apply a batch's formation writes the crude way, which is all these tests need. */
  function leave(writes: Batch['writes']): { batch: Batch; after: SaveBundle } {
    const after = persisted()
    const key = { formation: 'formations', formation_position: 'formation_positions' } as const
    for (const write of writes) {
      if (write.entity !== 'formation' && write.entity !== 'formation_position') continue
      const rows = after[key[write.entity]] as Array<{ id: string; version?: number }>
      const id = write.op === 'delete' ? write.id : write.row.id
      const kept = rows.filter((row) => row.id !== id)
      if (write.op !== 'delete') kept.push({ ...write.row, version: 1 })
      ;(after as Record<string, unknown>)[key[write.entity]] = kept
    }
    return { batch: batch(writes), after }
  }

  const sizeRule = ({ batch: b, after }: { batch: Batch; after: SaveBundle }) =>
    validateSaveAfterBatch(b, after).filter((r) => r.rule === 'formation_size')

  const position = (id: string) =>
    persistedRow(persisted().formation_positions.find((p) => p.id === id)!)

  it('passes a formation created with its eleven positions in one batch', () => {
    const formation = '00000000-0000-4000-8000-0000000000f0'
    const positions = persisted().formation_positions.map(({ version: _v, ...p }, n) => ({
      ...p,
      id: `00000000-0000-4000-8000-0000000000f${(n + 1).toString(16)}`,
      formation_id: formation,
    }))
    const writes: Batch['writes'] = [
      {
        op: 'create',
        entity: 'formation',
        row: { id: formation, club_id: ids.club, name: '4-4-2', sort_order: 1 },
      },
      ...positions.map((row) => ({
        op: 'create' as const,
        entity: 'formation_position' as const,
        row,
      })),
    ]
    expect(validateBatch(batch(writes)).ok).toBe(true)
    expect(sizeRule(leave(writes))).toEqual([])
  })

  it('refuses a batch that deletes a position without adding one', () => {
    const writes: Batch['writes'] = [
      { op: 'delete', entity: 'formation_position', id: outfieldPositionIds[9]!, version: 1 },
    ]
    expect(sizeRule(leave(writes))).toMatchObject([
      { entity: 'formation', id: ids.formation, rule: 'formation_size' },
    ])
  })

  it('passes a shape change that swaps three codes in one batch', () => {
    // 4-2-3-1 → 4-3-3: the two holding midfielders and the AMC become DM, MCR, MCL.
    const swaps = [
      [
        outfieldPositionIds[4]!,
        'DM',
        'Defensive Midfield',
        'Defensive Midfielder',
        'Defensive Midfielder',
      ],
      [
        outfieldPositionIds[5]!,
        'MCR',
        'Central Midfield',
        'Central Midfielder',
        'Central Midfielder',
      ],
      [
        outfieldPositionIds[7]!,
        'MCL',
        'Central Midfield',
        'Central Midfielder',
        'Central Midfielder',
      ],
    ] as const
    const writes: Batch['writes'] = swaps.map(
      ([id, slot_code, position_group, in_possession_role, out_of_possession_role]) => ({
        op: 'update',
        entity: 'formation_position',
        row: {
          ...position(id),
          slot_code,
          position_group,
          in_possession_role,
          out_of_possession_role,
        },
      }),
    )
    expect(validateBatch(batch(writes)).ok).toBe(true)
    expect(sizeRule(leave(writes))).toEqual([])
  })

  it('passes deleting a formation along with its positions', () => {
    const save = persisted()
    const writes: Batch['writes'] = [
      { op: 'delete', entity: 'formation', id: ids.formation, version: 1 },
      ...save.formation_positions.map((p) => ({
        op: 'delete' as const,
        entity: 'formation_position' as const,
        id: p.id,
        version: 1,
      })),
    ]
    expect(sizeRule(leave(writes))).toEqual([])
  })
})
