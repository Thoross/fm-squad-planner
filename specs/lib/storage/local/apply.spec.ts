// The batch applier as a pure function. The conformance spec covers what it
// does through the store; this covers the one guard the store cannot reach.
import { describe, expect, it } from 'vitest'
import { applyBatchToBundle } from '#lib/storage/local/apply.ts'
import { batch, newSave, player } from '../testing/fixtures'

describe('applyBatchToBundle', () => {
  it('refuses a write the version check gave no version for', () => {
    const save = newSave()
    const added = player(save.clubs[0].id)

    expect(() =>
      applyBatchToBundle(
        save,
        batch([{ op: 'create', entity: 'player', row: added }]),
        [],
        '2027-01-01T00:00:00.000Z',
      ),
    ).toThrowError(`no version for player:${added.id}`)
  })
})
