import { describe, it, expect } from 'vite-plus/test'
import { created, onLocal } from '../testing/activeSaveFixtures'

describe('toFile', () => {
  it('exports the loaded save as it stands, without what the store set', async () => {
    const { save, bundle } = await created()
    const now = new Date(2026, 10, 18)

    const file = save.toFile(now)

    expect(file.name).toBe('Test Manager — FM26 — 2026-11-18.fmsp.json')
    expect(JSON.parse(file.contents).save).toEqual(bundle)
  })

  it('stamps the file with the time by default', async () => {
    const { save } = await created()

    expect(Date.parse(JSON.parse(save.toFile().contents).exported_at)).toBeLessThanOrEqual(
      Date.now(),
    )
  })

  it('needs a loaded save', () => {
    expect(() => onLocal().save.toFile()).toThrow('no save is loaded')
  })
})
