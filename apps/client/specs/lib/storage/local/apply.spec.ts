// The batch applier as a pure function. The conformance spec covers what it
// does through the store; this covers the one guard the store cannot reach.
import { describe, expect, it } from 'vite-plus/test'
import { applyBatchToBundle, deleteFromBundle } from '#lib/storage/local/apply.ts'
import { batch } from '../testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { player } from '#specs/fixtures/utils.ts'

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

describe('deleteFromBundle', () => {
  it('runs the cascades but stamps nothing, leaving the input alone', () => {
    const save = newSave()
    const club = save.clubs[0]

    const after = deleteFromBundle(save, 'season', save.seasons[0].id)

    expect(after.seasons).toEqual([])
    expect(after.clubs).toEqual([{ ...club, active_season_id: null }])
    expect(save.seasons).toHaveLength(1)
  })
})
