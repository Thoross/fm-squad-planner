import { page } from 'vite-plus/test/browser'
import { createRawSnippet } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Layout from '../../../src/routes/(app)/+layout.svelte'
import { newSave } from '#specs/fixtures/newSave.ts'

const { goto } = vi.hoisted(() => ({ goto: vi.fn().mockResolvedValue(undefined) }))
vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/squad') } }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../testing/mock-active-save')).mockActiveSave(importOriginal),
)

const children = createRawSnippet(() => ({ render: () => '<p>The screen</p>' }))

afterEach(() => {
  activeSave.status = 'booting'
  activeSave.current = null
  activeSave.backupNudge = false
  vi.mocked(goto).mockClear()
})

describe('the shell layout', () => {
  it('waits while the save opens', async () => {
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('status')).toHaveTextContent('Opening your save…')
    expect(page.getByText('The screen').query()).toBeNull()
  })

  it('shows the account skeleton while the account is asked for a save', async () => {
    activeSave.status = 'checking'
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('status')).toHaveTextContent('Checking your account…')
    expect(page.getByText('The screen').query()).toBeNull()
  })

  it('renders the screen under the header once ready', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('banner')).toBeVisible()
    await expect.element(page.getByRole('main')).toHaveTextContent('The screen')
    await expect
      .element(page.getByRole('link', { name: 'Squad' }))
      .toHaveAttribute('aria-current', 'page')
  })

  it('shows the registration row directly under the header, with Squad’s link', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    await render(Layout, { children, params: {}, data: {} })

    const row = page.getByRole('group', { name: 'Registration' })
    await expect.element(row).toBeVisible()
    expect(page.getByRole('banner').element().nextElementSibling).toBe(row.element())
    await expect
      .element(row.getByRole('link', { name: 'Review registration' }))
      .toHaveAttribute('href', '/registration')
  })

  it('shows no registration row when the active club has no active season', async () => {
    const bundle = newSave()
    bundle.clubs[0]!.active_season_id = null
    activeSave.current = { revision: 0, document: bundle }
    activeSave.status = 'ready'
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('banner')).toBeVisible()
    expect(page.getByRole('group', { name: 'Registration' }).query()).toBeNull()
  })

  it('nudges for a backup when the browser may clear the save', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    activeSave.backupNudge = true
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('alert', { name: 'Backup' })).toBeVisible()
  })

  it('keeps the screen under the overlay when the save turns out outdated', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'outdated'
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('main')).toHaveTextContent('The screen')
  })

  it('waits under the overlay when the save was outdated at boot', async () => {
    activeSave.status = 'outdated'
    await render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByRole('status')).toHaveTextContent('Opening your save…')
  })

  it('sends a visitor with no save to setup', async () => {
    await render(Layout, { children, params: {}, data: {} })
    activeSave.status = 'empty'

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/new', { replaceState: true }))
  })
})
