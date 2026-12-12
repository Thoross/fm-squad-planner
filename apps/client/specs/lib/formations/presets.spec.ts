import { describe, expect, it } from 'vite-plus/test'
import { isSlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { PRESETS } from '#lib/formations/presets.ts'

describe('the formation presets', () => {
  it('are the ten ADR 0019 ships, in its order', () => {
    expect(PRESETS.map((preset) => preset.name)).toEqual([
      '4-4-2',
      '4-2-3-1',
      '4-3-3 (holding DM)',
      '4-3-3 (flat three)',
      '4-1-4-1',
      '4-4-1-1',
      '4-4-2 diamond',
      '3-5-2 (wing-backs)',
      '5-3-2 (wing-backs)',
      '3-4-3',
    ])
  })

  it.each(PRESETS)('$name names only slot codes the catalogue has', ({ slots }) => {
    expect(slots.filter((code) => !isSlotCode(code))).toEqual([])
  })

  it.each(PRESETS)('$name is eleven different codes, one of them GK', ({ slots }) => {
    expect(new Set(slots).size).toBe(11)
    expect(slots).toContain('GK')
  })

  it('are frozen, so choosing one can only copy it', () => {
    expect(Object.isFrozen(PRESETS)).toBe(true)
    for (const preset of PRESETS) {
      expect(Object.isFrozen(preset)).toBe(true)
      expect(Object.isFrozen(preset.slots)).toBe(true)
    }
  })

  it('are ten different shapes', () => {
    const shapes = PRESETS.map(({ slots }) => [...slots].sort().join(' '))
    expect(new Set(shapes).size).toBe(10)
  })
})
