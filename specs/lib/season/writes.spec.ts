import { describe, expect, it } from 'vitest'
import { deleteOf, updateOf } from '#lib/season/writes.ts'
import { newSave } from '../storage/testing/fixtures'
import { stored } from './testing/advanced'

describe('the season batches’ writes', () => {
  it('are conditional on the version each row was loaded with', () => {
    const save = stored()

    expect(updateOf('club', save.clubs[0], { name: 'Club A' })).toMatchObject({
      op: 'update',
      entity: 'club',
      row: { name: 'Club A', version: 1 },
    })
    expect(deleteOf('season', save.seasons[0])).toEqual({
      op: 'delete',
      entity: 'season',
      id: save.seasons[0].id,
      version: 1,
    })
  })

  it('refuse a row that is not stored yet', () => {
    const save = newSave()

    expect(() => deleteOf('season', save.seasons[0])).toThrow('is not stored yet')
  })
})
