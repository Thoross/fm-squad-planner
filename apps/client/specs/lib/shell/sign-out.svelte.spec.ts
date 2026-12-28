// What stops a sign-out part way (ADR 0010 §6, ADR 0014 §2). Its dialog has its own spec.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { session } from '#lib/auth/session.svelte.ts'
import { importReview } from '#lib/import/import-review.svelte.ts'
import { SignOut, unsentText } from '#lib/shell/sign-out.svelte.ts'
import { inAccount, rename } from '../save/testing/accountFixtures'
import { named } from '../save/testing/holds'

const { goto } = vi.hoisted(() => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('$app/navigation', () => ({ goto }))

beforeEach(() => {
  vi.spyOn(session, 'signOut').mockResolvedValue()
})

afterEach(() => {
  Object.assign(importReview, { guarded: false, onDiscard: null })
  vi.restoreAllMocks()
  goto.mockClear()
})

describe('signing out', () => {
  it('stays when the account refuses a change, leaving the notice up, and goes next time', async () => {
    const { save, store } = await inAccount([named('First career')])
    const signOut = new SignOut()
    rename(save)

    const done = signOut.start(save)
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    const { batch_id } = store.sent[0].batch
    store.sent[0].resolve({ outcome: 'conflict', batch_id, revision: 0, rows: [] })
    await done

    expect(save.notSaved).toBe('conflict')
    expect(signOut.step).toEqual({ kind: 'idle' })
    expect(session.signOut).not.toHaveBeenCalled()

    await signOut.start(save)

    expect(session.signOut).toHaveBeenCalledOnce()
  })

  it('waits while the import page asks about its review, and carries on after Discard', async () => {
    const { save } = await inAccount([named('First career')])
    const signOut = new SignOut()
    importReview.guarded = true

    await signOut.start(save)

    expect(goto).toHaveBeenCalledOnce()
    expect(signOut.step).toEqual({ kind: 'idle' })
    expect(session.signOut).not.toHaveBeenCalled()

    importReview.guarded = false
    await importReview.onDiscard?.()

    expect(session.signOut).toHaveBeenCalledOnce()
  })
})

it('says how many changes would be lost', () => {
  expect(unsentText(1)).toBe('1 change hasn’t reached your account and will be lost.')
  expect(unsentText(2)).toBe('2 changes haven’t reached your account and will be lost.')
})
