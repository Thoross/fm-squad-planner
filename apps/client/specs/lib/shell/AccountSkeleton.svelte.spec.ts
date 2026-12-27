import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { session } from '#lib/auth/session.svelte.ts'
import AccountSkeleton from '#lib/shell/AccountSkeleton.svelte'

afterEach(() => {
  session.status = { kind: 'signed-out' }
})

describe('AccountSkeleton', () => {
  it('never says not signed in while the session is restored', async () => {
    session.status = { kind: 'restoring' }
    await render(AccountSkeleton)

    await expect.element(page.getByRole('status')).toHaveTextContent('Checking your account…')
    expect(page.getByRole('button').query()).toBeNull()
  })

  it('waits on the save once signed in', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
    await render(AccountSkeleton)

    await expect.element(page.getByRole('status')).toHaveTextContent('Opening your save…')
  })
})
