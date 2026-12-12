import { describe, it, expect, vi } from 'vite-plus/test'
import { stamped } from '../testing/activeSaveFixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { scriptedStore } from '../testing/scripted-store'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { player } from '#specs/fixtures/utils.ts'
import { flushPromises } from '#specs/utils/flushPromises.ts'

describe('persistence', () => {
  /** A browser that answers `persisted` and `persist` as told. */
  function storage(persisted: boolean | Error, persist: boolean | Error = false) {
    const answer = (value: boolean | Error) =>
      vi.fn(() => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value)))
    return { persisted: answer(persisted), persist: answer(persist) }
  }

  async function editedWith(browser: ReturnType<typeof storage> | null) {
    const bundle = stamped(newSave())
    const store = scriptedStore()
    vi.mocked(store.loadSave).mockResolvedValue({ revision: 0, document: bundle })
    const save = createActiveSave({
      select: () => Promise.resolve({ mode: 'local', store, saveId: bundle.save.id }),
      storage: browser,
    })
    await save.boot()
    const edit = () =>
      save.edit([{ op: 'create', entity: 'player', row: player(bundle.clubs[0].id) }])
    return { save, edit }
  }

  it('asks for nothing before the first edit', async () => {
    const browser = storage(false)
    const { save } = await editedWith(browser)

    expect(browser.persisted).not.toHaveBeenCalled()
    expect(save.backupNudge).toBe(false)
  })

  it('asks once, after the first edit, and nudges when refused', async () => {
    const browser = storage(false, false)
    const { save, edit } = await editedWith(browser)

    edit()
    edit()
    await vi.waitFor(() => expect(save.backupNudge).toBe(true))

    expect(browser.persist).toHaveBeenCalledTimes(1)
    save.dismissBackupNudge()
    expect(save.backupNudge).toBe(false)
  })

  it('does not nudge when persistence is granted', async () => {
    const browser = storage(false, true)
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persist).toHaveBeenCalled())
    await flushPromises()

    expect(save.backupNudge).toBe(false)
  })

  it('does not ask again when the save already persists', async () => {
    const browser = storage(true)
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persisted).toHaveBeenCalled())
    await flushPromises()

    expect(browser.persist).not.toHaveBeenCalled()
    expect(save.backupNudge).toBe(false)
  })

  it('proves nothing when the browser fails to answer', async () => {
    const browser = storage(new Error('no'))
    const { save, edit } = await editedWith(browser)

    edit()
    await vi.waitFor(() => expect(browser.persisted).toHaveBeenCalled())
    await flushPromises()

    expect(save.backupNudge).toBe(false)
  })

  it('does nothing in a browser with no storage manager', async () => {
    const { save, edit } = await editedWith(null)

    expect(edit()).toEqual({ ok: true })
    await flushPromises()

    expect(save.backupNudge).toBe(false)
  })
})
