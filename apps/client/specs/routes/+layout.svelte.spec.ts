import { page as appPage } from '$app/state'
import { page } from 'vite-plus/test/browser'
import { createRawSnippet, tick } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { accountDeletion } from '#lib/account/account-deletion.svelte.ts'
import { session } from '#lib/auth/session.svelte.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { upload } from '#lib/storage/upload.svelte.ts'
import { loaded } from '#specs/fixtures/loaded.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import Layout from '../../src/routes/+layout.svelte'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('./testing/mock-active-save')).mockActiveSave(importOriginal),
)

vi.mock('#lib/storage/upload.svelte.ts', () => {
  const upload = $state({
    step: { kind: 'idle' },
    showing: false,
    uploaded: null,
    follow: vi.fn(),
    dismiss: vi.fn(),
  })
  return { upload }
})

vi.mock('$app/state', () => {
  const page = $state({ url: new URL('http://localhost/account'), route: { id: null } })
  return { page }
})

const children = createRawSnippet(() => ({ render: () => '<p>The page itself</p>' }))

afterEach(() => {
  activeSave.status = 'booting'
  accountDeletion.deleted = null
  appPage.route.id = null
})

describe('the root layout', () => {
  it('renders the page inside it', async () => {
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByText('The page itself')).toBeVisible()
  })

  it('gives the document the app icon', async () => {
    await render(Layout, { children, params: {}, data: {} })

    expect(document.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toMatch(
      /favicon.*\.svg/,
    )
  })

  it('titles the tab for the deleted account, whatever page is behind it', async () => {
    appPage.route.id = '/(account)/account'
    await render(Layout, { children, params: {}, data: {} })
    await expect.poll(() => document.title).toBe('Account · FM Squad Planner')

    accountDeletion.deleted = { files: [], browser: 'none' }
    await expect.poll(() => document.title).toBe('Account deleted · FM Squad Planner')

    // Back: the route changes, the final screen stays.
    appPage.route.id = '/(app)/squad'
    await tick()
    expect(document.title).toBe('Account deleted · FM Squad Planner')
  })

  it('boots the active save, and watches it until unmounted', async () => {
    const boot = vi.spyOn(activeSave, 'boot')
    const stop = vi.fn()
    vi.spyOn(activeSave, 'watch').mockReturnValue(stop)

    const { unmount } = await render(Layout, { children, params: {}, data: {} })
    expect(boot).toHaveBeenCalled()

    await unmount()
    expect(stop).toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('shows the blocking screen in place of the page when storage is blocked', async () => {
    await render(Layout, { children, params: {}, data: {} })
    activeSave.status = 'blocked'

    await expect
      .element(page.getByRole('heading', { name: /preventing FM Squad Planner/ }))
      .toBeVisible()
    expect(page.getByText('The page itself').query()).toBeNull()
  })

  it('offers Retry in place of the page when the account can’t be reached', async () => {
    const retry = vi.spyOn(activeSave, 'retryAccount').mockResolvedValue()
    const go = vi.spyOn(activeSave, 'continueWithoutAccount').mockResolvedValue()
    await render(Layout, { children, params: {}, data: {} })
    activeSave.status = 'checking'
    activeSave.cantReach = true

    await page.getByRole('button', { name: 'Retry' }).click()
    await page.getByRole('button', { name: 'Continue without an account' }).click()

    expect(page.getByText('The page itself').query()).toBeNull()
    expect(retry).toHaveBeenCalledOnce()
    expect(go).toHaveBeenCalledOnce()
    activeSave.cantReach = false
    vi.restoreAllMocks()
  })

  it('puts the outdated overlay over the page', async () => {
    await render(Layout, { children, params: {}, data: {} })
    activeSave.status = 'outdated'

    await expect
      .element(page.getByRole('alertdialog', { name: 'A newer version is open' }))
      .toBeVisible()
  })
})

describe('the session in the root layout', () => {
  it('starts, and is watched until unmounted', async () => {
    const start = vi.spyOn(session, 'start')
    const stop = vi.fn()
    vi.spyOn(session, 'watch').mockReturnValue(stop)

    const { unmount } = await render(Layout, { children, params: {}, data: {} })
    expect(start).toHaveBeenCalled()

    await unmount()
    expect(stop).toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})

describe('the upload in the root layout', () => {
  afterEach(() => {
    session.signInFailed = false
    upload.uploaded = null
    activeSave.current = null
  })

  it('follows the session, and shows its dialog over any page', async () => {
    await render(Layout, { children, params: {}, data: {} })
    expect(upload.follow).toHaveBeenCalled()

    await activeSave.boot()
    loaded(newSave(), activeSave)
    Object.assign(upload, { step: { kind: 'asking', room: 'yes' }, showing: true })
    await expect
      .element(page.getByRole('alertdialog', { name: 'Upload this save to your account?' }))
      .toBeVisible()
    await expect.element(page.getByText('Test Manager', { exact: true })).toBeVisible()
    Object.assign(upload, { step: { kind: 'idle' }, showing: false })
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('says a sign-out didn’t reach Kinde, until dismissed', async () => {
    await render(Layout, { children, params: {}, data: {} })
    session.signOutFailed = true

    const toast = page.getByRole('alert').filter({ hasText: 'signed out here' })
    await expect.element(toast).toBeVisible()
    await toast.getByRole('button', { name: 'Dismiss' }).click()

    expect(session.signOutFailed).toBe(false)
  })

  it('says an upload landed until dismissed, clear of any other toast', async () => {
    await render(Layout, { children, params: {}, data: {} })
    session.signInFailed = true
    upload.uploaded = 'First career (2)'

    const landed = page
      .getByRole('alert')
      .filter({ hasText: '“First career (2)” is now on your account.' })
    const failed = page.getByRole('alert').filter({ hasText: "Sign-in didn't complete." })
    await expect.element(landed).toBeVisible()
    await expect.element(failed).toBeVisible()
    expect(failed.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      landed.element().getBoundingClientRect().top,
    )

    await landed.getByRole('button', { name: 'Dismiss' }).click()
    await expect.element(landed).not.toBeInTheDocument()
    await expect.element(failed).toBeVisible()
  })
})
