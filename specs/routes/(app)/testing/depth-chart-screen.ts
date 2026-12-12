// The depth chart screen's specs share one active save, booted on a scripted
// store so every edit goes through the real queue. Use with:
//   vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
//     (await import('./testing/depth-chart-screen')).mockActiveSave(importOriginal))
//   beforeEach(boot)
//   afterEach(settle)
// It imports no active-save itself: the mock's factory loads this module.
import { page } from 'vitest/browser'
import { expect, vi } from 'vitest'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import { addFormation } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { appliedFor, scriptedStore } from '../../../lib/save/testing/scripted-store'
import { newSave } from '../../../lib/storage/testing/fixtures'
import { named } from '../../../lib/players/testing/named.ts'

export const store = scriptedStore()
let activeSave: ActiveSaveModule.ActiveSave

export async function mockActiveSave(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as typeof ActiveSaveModule
  const bundle = newSave()
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve({ revision: 0, document: structuredClone(bundle) }),
  )
  activeSave = actual.createActiveSave({
    select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
  })
  return { ...actual, activeSave }
}

export const doc = () => activeSave.current!.document
export const club = () => activeSave.activeClub!

/** Store whatever the queue sent, each batch one revision on. */
export const drain = () =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, activeSave.current!.revision + 1))
    }
    expect(activeSave.saving).toBe('idle')
  })

export async function boot() {
  await activeSave.boot()
  // The store holds what the screen shows: a delete reloads the save, and
  // should find the delete made.
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve(JSON.parse(JSON.stringify(activeSave.current))),
  )
  const document = doc()
  document.formations = []
  document.formation_positions = []
  document.depth_slots = []
  document.clubs[0].active_formation_id = null
}

export async function settle() {
  activeSave.reloading = false
  vi.restoreAllMocks()
  await drain()
}

/** Give the club these presets as formations, the first active, through the queue. */
export async function given(...names: string[]) {
  for (const name of names) {
    const preset = PRESETS.find((p) => p.name === name)!
    expect(activeSave.edit(addFormation(doc(), club(), name, preset.slots)).ok).toBe(true)
  }
  if (names.length > 0) {
    const first = doc().formations.find((f) => f.name === names[0])!
    activeSave.edit([
      { op: 'update', entity: 'club', row: { ...club(), active_formation_id: first.id } },
    ])
  }
  await drain()
}

export const tab = (name: string) => named('tab', name)
/** The formations' tabs, without the trailing "+". */
export const tabNames = () =>
  page
    .getByRole('tab')
    .elements()
    .filter((el) => el.getAttribute('aria-label') !== 'Add a formation')
    .map((el) => el.textContent.trim())
/** The pitch's cards' slot codes, in the order a screen reader meets them. */
export const cardCodes = () =>
  page
    .getByRole('group', { name: 'Depth chart' })
    .getByRole('button')
    .elements()
    .map((el) => el.querySelector('[data-slot="slot-chip"]')!.textContent.trim())
export const activeName = () => activeSave.activeFormation?.name
export const gridDialog = () => page.getByRole('dialog', { name: 'New formation' })
