import { type BrowserPage } from 'vite-plus/test/browser'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { addFormation } from '#lib/formations/edits.ts'
import { expect, vi } from 'vite-plus/test'
import { named } from '#specs/lib/players/testing/named.ts'
import { appliedFor, type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import type { LoadedSave } from '@thoross/fm-squad-planner-shared'

export const doc = (activeSave: ActiveSaveModule.ActiveSave) => activeSave.current!.document
export const club = (activeSave: ActiveSaveModule.ActiveSave) => activeSave.activeClub!

export const drain = (store: ScriptedStore) =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, activeSave.current!.revision + 1))
    }
    expect(activeSave.saving).toBe('idle')
  })

/** Store whatever the queue sent, each batch one revision on. */

/** Give the club these presets as formations, the first active, through the queue. */
export async function given(
  store: ScriptedStore,
  activeSave: ActiveSaveModule.ActiveSave,
  ...names: string[]
) {
  for (const name of names) {
    const preset = PRESETS.find((p) => p.name === name)!
    expect(
      activeSave.edit(addFormation(doc(activeSave), club(activeSave), name, preset.slots)).ok,
    ).toBe(true)
  }
  if (names.length > 0) {
    const first = doc(activeSave).formations.find((f) => f.name === names[0])!
    activeSave.edit([
      { op: 'update', entity: 'club', row: { ...club(activeSave), active_formation_id: first.id } },
    ])
  }
  await drain(store)
}

export const tab = (name: string) => named('tab', name)
/** The formations' tabs, without the trailing + Add formation…. */
export const tabNames = (page: BrowserPage) =>
  page
    .getByRole('tablist', { name: 'Formations' })
    .getByRole('tab')
    .elements()
    .map((el) => el.textContent.trim())
    .filter((name) => name !== 'Add formation…')
/** The pitch's cards' slot codes, in the order a screen reader meets them. */
export const cardCodes = (page: BrowserPage) =>
  page
    .getByRole('group', { name: 'Depth chart' })
    .getByRole('button')
    .elements()
    .map((el) => el.querySelector('[data-slot="slot-chip"]')!.textContent.trim())
export const activeName = (activeSave: ActiveSaveModule.ActiveSave) =>
  activeSave.activeFormation?.name
export const gridDialog = (page: BrowserPage) => page.getByRole('dialog', { name: 'New formation' })

export const resetDoc = (activeSave: ActiveSaveModule.ActiveSave) => async () => {
  await activeSave.boot()
  // The one save lives across tests: strip the formations each one may have added.
  const document = doc(activeSave)
  document.formations = []
  document.formation_positions = []
  document.depth_slots = []
  document.clubs[0].active_formation_id = null
}

export const resetStore = (store: ScriptedStore) => async () => {
  vi.restoreAllMocks()
  await drain(store)
  activeSave.reloading = false
}

export type Slots = LoadedSave['document']['depth_slots']

export const getActiveNames = (
  activeSave: ActiveSaveModule.ActiveSave,
  filterCondition: (slot: Slots[number]) => boolean,
) => {
  return doc(activeSave)
    .depth_slots.filter(filterCondition)
    .sort((a, b) => a.rank - b.rank)
    .map((s) => doc(activeSave).players.find((p) => p.id === s.player_id)!.name)
}
