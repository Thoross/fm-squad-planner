// The one active save, over an account and a browser store the spec fills.
// Use with:
//   vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
//     (await import('../testing/mock-account-save')).mockAccountSave(importOriginal))
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import type { SelectRequest, Selection } from '#lib/storage/selector.ts'
import { nextSave } from '#lib/storage/selector.ts'
import { holds } from '../../lib/save/testing/holds'
import { scriptedStore, type ScriptedStore } from '../../lib/save/testing/scripted-store'

export const stores = {} as { account: ScriptedStore; local: ScriptedStore }

export async function mockAccountSave(importOriginal: () => Promise<unknown>) {
  const actual = (await importOriginal()) as typeof ActiveSaveModule
  const account = (stores.account = scriptedStore())
  const local = (stores.local = scriptedStore())
  holds(account, [])
  holds(local, [])
  const select = async ({ checking }: SelectRequest): Promise<Selection> => {
    const [kept] = await local.listSaves()
    if (kept !== undefined) {
      return { mode: 'local', store: local, saveId: kept.id }
    }
    checking()
    const next = nextSave(await account.listSaves())
    return { mode: 'account', store: account, saveId: next?.id ?? null }
  }
  return { ...actual, activeSave: actual.createActiveSave({ select, account, storage: null }) }
}

/** Fill both stores, and open what boot would: the browser's save, else the first of the account's. */
export async function bootWith(
  save: ActiveSaveModule.ActiveSave,
  account: SaveBundle[],
  browser: SaveBundle[] = [],
): Promise<void> {
  stores.account.sent.length = 0
  holds(stores.account, account)
  holds(stores.local, browser)
  await save.retryAccount()
}
