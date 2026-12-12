import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { newSave } from './newSave'

export const storedSave = (save: SaveBundle = newSave()): SaveBundle => {
  const next = structuredClone(save) as unknown as Record<string, unknown>
  const stamp = (row: Record<string, unknown>) => ({ ...row, version: 1 })
  for (const [key, value] of Object.entries(next)) {
    if (key === 'save') {
      next.save = stamp(value as Record<string, unknown>)
    } else if (key !== 'player_positions') {
      next[key] = (value as Record<string, unknown>[]).map(stamp)
    }
  }
  return next as unknown as SaveBundle
}
