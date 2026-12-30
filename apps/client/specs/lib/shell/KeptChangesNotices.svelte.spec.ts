import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import { createActiveSave } from '#lib/save/active-save.svelte.ts'
import { openLocalStore } from '#lib/storage/local.ts'
import KeptChangesNotices from '#lib/shell/KeptChangesNotices.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { id } from '#specs/fixtures/utils.ts'

afterEach(() => {
  session.status = { kind: 'signed-out' }
})

const alerts = () => page.getByRole('alert')

/** The notices over `open`, with changes kept for it and for two other saves. */
const shown = async () => {
  const local = await openLocalStore({ name: `fmsp-notices-${id()}` })
  const open = newSave()
  for (const [save_id, save_name] of [
    [open.save.id, 'Open now'],
    [id(), 'Road to Europe'],
    [id(), 'First career'],
  ]) {
    const stash = { user_id: 'kp_sam', save_id, save_name, in_flight: null }
    await local.keepPendingWrites({ id: id(), ...stash, waiting: [], queued: [] })
  }
  const save = loaded(open, createActiveSave({ openLocal: async () => local }))
  await save.kept.load()
  await render(KeptChangesNotices, { save })
  return save
}

describe('the notices about kept changes', () => {
  it('names each save that isn’t open once its user is signed in, until dismissed', async () => {
    const save = await shown()
    expect(alerts().elements()).toHaveLength(0)
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }

    const road = alerts().filter({ hasText: 'Road to Europe' })
    await expect
      .element(road)
      .toMatchTextContent(
        'Your unsent changes to “Road to Europe” are kept. They’ll be saved when you next open it.',
      )
    expect(alerts().elements()).toHaveLength(2)
    await road.getByRole('button', { name: 'Dismiss' }).click()
    await expect.element(road).not.toBeInTheDocument()
    expect(alerts().elements()).toHaveLength(1)

    // One of them may be the save being opened.
    save.status = 'checking'
    await expect.element(alerts()).not.toBeInTheDocument()
  })

  it('says a save was deleted elsewhere, until dismissed', async () => {
    const save = loaded()
    save.kept.deleted = ['Road to Europe', 'First career']
    await render(KeptChangesNotices, { save })

    const road = alerts().filter({ hasText: 'Road to Europe' })
    await expect
      .element(road)
      .toMatchTextContent(
        '“Road to Europe” was deleted on another device, so your unsent changes couldn’t be saved.',
      )
    await road.getByRole('button', { name: 'Dismiss' }).click()

    expect(save.kept.deleted).toEqual(['First career'])
  })
})
