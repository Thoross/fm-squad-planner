import { validateSave } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import { mintFreshIds } from '#lib/save/fresh-ids.ts'
import { fullSave } from '../storage/testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

/** A mint that counts, so a test can map each fresh id back to the one it replaced. */
function counting() {
  let next = 0
  return () => `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g

describe('mintFreshIds', () => {
  it('gives every row a fresh id, leaving none of the old ones anywhere', () => {
    const save = fullSave()
    const before = new Set(JSON.stringify(save).match(UUID))

    const fresh = mintFreshIds(save, () => crypto.randomUUID())

    const after = new Set(JSON.stringify(fresh).match(UUID))
    expect([...after].filter((uuid) => before.has(uuid))).toEqual([])
  })

  it('rewrites every reference with its row, so the save still holds together', () => {
    const fresh = mintFreshIds(fullSave(), () => crypto.randomUUID())

    expect(validateSave(fresh).ok).toBe(true)
  })

  it('changes nothing but the ids', () => {
    const save = fullSave()
    const replaced = new Map<string, string>()
    const mint = counting()

    const fresh = mintFreshIds(save, () => mint())

    // Map each fresh id back to the old one it took the place of, in order.
    const old = [...new Set(JSON.stringify(save).match(UUID))]
    const minted = [...new Set(JSON.stringify(fresh).match(UUID))]
    minted.forEach((uuid, index) => replaced.set(uuid, old[index]))
    const restored = JSON.stringify(fresh).replace(UUID, (uuid) => replaced.get(uuid)!)
    expect(JSON.parse(restored)).toEqual(save)
  })

  it('leaves the input as it was', () => {
    const save = newSave()
    const copy = structuredClone(save)

    mintFreshIds(save, () => crypto.randomUUID())

    expect(save).toEqual(copy)
  })

  it('leaves a reference to a row the save does not hold alone, for validation to report', () => {
    const save = newSave()
    const missing = id()
    save.save.active_club_id = missing

    const fresh = mintFreshIds(save, () => crypto.randomUUID())

    expect(fresh.save.active_club_id).toBe(missing)
    expect(fresh.clubs[0].save_id).toBe(fresh.save.id)
  })

  it('walks whatever shape it is given, so a damaged file reaches validation', () => {
    const damaged = { save: 'not a row', clubs: [null, 7, { id: 'c', save_id: 'c' }], seasons: 3 }

    const fresh = mintFreshIds(damaged, () => 'fresh')

    expect(fresh).toEqual({
      save: 'not a row',
      clubs: [null, 7, { id: 'fresh', save_id: 'fresh' }],
      seasons: 3,
    })
  })
})
