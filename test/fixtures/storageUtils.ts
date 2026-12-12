import type { SaveBundle } from '../../src/entities.js'
import type { Batch } from '../../src/storage.js'
import { batchId, ids, soundSave } from './save.js'

/** The sound save, as an implementation holds it: every row persisted at version 1. */
export const persisted = (): SaveBundle => {
  const save = soundSave()
  const stamp = <T extends object>(row: T) => Object.assign(row, { version: 1 })
  stamp(save.save)
  for (const key of [
    'clubs',
    'seasons',
    'players',
    'formations',
    'formation_positions',
    'depth_slots',
    'transfer_plans',
    'transfer_plan_sales',
    'transfer_plan_targets',
  ] as const) {
    for (const row of save[key]) stamp(row)
  }
  return save
}

/** A persisted row: the type an update demands, which only a stored row has. */
export type Persisted<T> = T & { version: number }
export const persistedRow = <T>(row: T) => row as Persisted<T>

export const keeper = (save: SaveBundle) => {
  return persistedRow(save.players.find((player) => player.id === ids.keeper)!)
}

export const batch = (writes: Batch['writes'], extra: Partial<Batch> = {}): Batch => {
  return { batch_id: batchId, writes, ...extra }
}
