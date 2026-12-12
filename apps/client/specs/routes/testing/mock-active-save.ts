// Route specs swap the one active save for one over a scripted store, so each
// spec can put the shell in the state it needs. Use with:
//   vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
//     (await import('./testing/mock-active-save')).mockActiveSave(importOriginal))
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import { scriptedStore } from '../../lib/save/testing/scripted-store'

export async function mockActiveSave(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as typeof ActiveSaveModule
  const store = scriptedStore()
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: null }),
    }),
  }
}
