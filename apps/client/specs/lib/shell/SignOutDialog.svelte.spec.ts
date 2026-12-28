// Signing out of an account save (ADR 0010 §6, ADR 0025 §8).
import { StorageError, type StorageErrorKind } from '@thoross/fm-squad-planner-shared'
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import SignOutDialog from '#lib/shell/SignOutDialog.svelte'
import { signOut } from '#lib/shell/sign-out.svelte.ts'
import { inAccount, rename } from '../save/testing/accountFixtures'
import { named } from '../save/testing/holds'
import { appliedFor } from '../save/testing/scripted-store'

const { goto } = vi.hoisted(() => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('$app/navigation', () => ({ goto }))

const dialog = () => page.getByRole('alertdialog')

/** Signing out with one change still on its way. */
const signingOut = async () => {
  const account = await inAccount([named('First career')])
  const { save } = account
  vi.spyOn(save, 'continueWithoutAccount').mockResolvedValue()
  rename(save)
  await render(SignOutDialog)
  return { ...account, done: signOut.start(save) }
}

const refuse = async (
  { store }: Awaited<ReturnType<typeof signingOut>>,
  kind: StorageErrorKind = 'unavailable',
) => {
  for (const at of [0, 1]) {
    await vi.waitFor(() => expect(store.sent.length).toBeGreaterThan(at))
    store.sent[at].reject(new StorageError(kind, kind))
  }
}

beforeEach(() => {
  session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
  vi.spyOn(session, 'signOut').mockImplementation(async (clear) => clear?.())
})

afterEach(() => {
  session.status = { kind: 'signed-out' }
  session.expired = false
  signOut.close()
  vi.restoreAllMocks()
  goto.mockClear()
})

describe('signing out of an account save', () => {
  it('waits for its changes, then goes home, drops the save and signs out', async () => {
    const out = await signingOut()

    await expect.element(dialog().getByText('Saving your changes…')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).toBeVisible()
    expect(session.signOut).not.toHaveBeenCalled()
    out.store.sent[0].resolve(appliedFor(out.store.sent[0].batch, 1))
    await out.done

    expect(goto).toHaveBeenCalledExactlyOnceWith('/')
    expect(session.signOut).toHaveBeenCalledOnce()
    expect(out.save.continueWithoutAccount).toHaveBeenCalledOnce()
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('asks when they can’t be stored, on Stay signed in', async () => {
    const out = await signingOut()
    await refuse(out)
    await out.done

    await expect
      .element(dialog().getByText('1 change hasn’t reached your account and will be lost.'))
      .toBeVisible()
    const stay = page.getByRole('button', { name: 'Stay signed in' })
    await expect.element(stay).toHaveFocus()
    await stay.click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(session.signOut).not.toHaveBeenCalled()
    expect(out.save.unsent).toBe(1)
  })

  it('goes without them on Sign out anyway', async () => {
    const out = await signingOut()
    await refuse(out)
    await page.getByRole('button', { name: 'Sign out anyway' }).click()

    await vi.waitFor(() => expect(out.save.continueWithoutAccount).toHaveBeenCalledOnce())
    expect(session.signOut).toHaveBeenCalledOnce()
  })

  it('leaves it to the signed-out dialog when the session ends meanwhile', async () => {
    const out = await signingOut()
    session.expired = true
    session.status = { kind: 'signed-out' }
    await refuse(out, 'unauthenticated')
    await out.done

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(signOut.step).toEqual({ kind: 'idle' })
    expect(session.signOut).not.toHaveBeenCalled()
  })

  it('stays up until the page has gone home, so nothing more can be edited', async () => {
    let arrive = () => {}
    goto.mockImplementationOnce(() => new Promise<void>((done) => (arrive = done)))
    const out = await signingOut()
    out.store.sent[0].resolve(appliedFor(out.store.sent[0].batch, 1))
    await vi.waitFor(() => expect(goto).toHaveBeenCalledOnce())

    await expect.element(dialog()).toBeVisible()
    arrive()
    await out.done

    await expect.element(dialog()).not.toBeInTheDocument()
  })
})
