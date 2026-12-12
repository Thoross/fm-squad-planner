import { afterEach, beforeEach } from 'vite-plus/test'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
import { loadFixture, mockActiveSave, settleWrites, shared } from '#specs/utils/mocks.ts'
import { plannerSave, withPlan } from './plan.ts'

export const mockPlannerSave = (importOriginal: () => Promise<unknown>) =>
  mockActiveSave(importOriginal, plannerSave())

export const plannerSaveWithPlan = (label: string, entries?: Parameters<typeof withPlan>[2]) =>
  withPlan(plannerSave(), label, entries)

/** Start each planner test with a clean save and settle its queued writes afterwards. */
export function usePlannerSave(save: ActiveSave) {
  const { store } = shared
  const doc = () => save.current!.document
  const load = (bundle: SaveBundle) => loadFixture(save, bundle)
  beforeEach(async () => {
    await save.boot()
    await save.settled()
    load(plannerSave())
  })
  afterEach(() => settleWrites(save, store))
  return { store, load, doc }
}
