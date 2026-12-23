import { describe, it, expect, vi } from 'vite-plus/test'
import { soundSave } from '../fixtures/save.js'
import { saveSchema } from '../../src/entities.js'
import { loadedSaveSchema, saveSummarySchema } from '../../src/storage.js'
import { persisted } from '../fixtures/storageUtils.js'

describe('version marks persistence', () => {
  it('is optional on an entity, and must be a positive integer', () => {
    const save = soundSave()
    expect(saveSchema.safeParse(save.save).success).toBe(true)
    expect(saveSchema.safeParse({ ...save.save, version: 3 }).success).toBe(true)
    expect(saveSchema.safeParse({ ...save.save, version: 0 }).success).toBe(false)
  })

  it('is not on the save as is_active; SaveSummary carries is_active', () => {
    const save = soundSave().save
    expect(saveSchema.parse({ ...save, is_active: true })).not.toHaveProperty('is_active')
    const listed = {
      edited_at: '2026-12-21T10:00:00.000Z',
      club_name: 'Test United',
      season_label: null,
      is_active: true,
    }
    expect(saveSummarySchema.parse({ ...save, ...listed, display_currency: 'GBP' })).toEqual({
      id: save.id,
      name: save.name,
      manager_name: save.manager_name,
      save_type: save.save_type,
      game_label: save.game_label,
      ...listed,
    })
  })

  it('loads a save as a document beside its revision', () => {
    const loaded = loadedSaveSchema.parse({ revision: 7, document: persisted() })
    expect(loaded.revision).toBe(7)
    expect(loaded.document.save.version).toBe(1)
  })
})
