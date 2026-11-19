import { page } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import AppHeader from '#lib/shell/AppHeader.svelte'
import { newSave, season, snapshotFor } from '../storage/testing/fixtures'
import { loaded } from './testing/loaded'

describe('the shell header', () => {
  it('names the club and the active season', async () => {
    render(AppHeader, { save: loaded(), pathname: '/' })

    await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
  })

  it('names the club alone when it has no active season', async () => {
    const bundle = newSave()
    bundle.clubs[0].active_season_id = null
    render(AppHeader, { save: loaded(bundle), pathname: '/' })

    await expect.element(page.getByText('Test United', { exact: true })).toBeVisible()
  })

  it('navigates between screens, marking the current one', async () => {
    render(AppHeader, { save: loaded(), pathname: '/squad' })

    const nav = page.getByRole('navigation', { name: 'Screens' })
    const links = nav.getByRole('link')
    await expect.element(links.nth(0)).toHaveAccessibleName('Depth chart')
    expect(links.elements().map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/squad',
      '/statistics',
      '/transfers',
      '/budget',
      '/import',
    ])
    await expect
      .element(nav.getByRole('link', { name: 'Squad' }))
      .toHaveAttribute('aria-current', 'page')
    await expect
      .element(nav.getByRole('link', { name: 'Budget' }))
      .not.toHaveAttribute('aria-current')
  })

  it('opens the save menu', async () => {
    render(AppHeader, { save: loaded(), pathname: '/' })

    await page.getByRole('button', { name: 'Save menu' }).click()

    await expect
      .element(page.getByRole('menuitem', { name: 'Save settings' }))
      .toHaveAttribute('href', '/settings')
    await expect
      .element(page.getByRole('menuitem', { name: 'New save' }))
      .toHaveAttribute('href', '/new')
  })

  it('says when it is saving, and offers a retry when a change is held', async () => {
    const save = loaded()
    const retry = vi.spyOn(save, 'retry').mockImplementation(() => {})
    render(AppHeader, { save, pathname: '/' })
    expect(document.querySelector('[role="status"]')).toBeNull()

    save.saving = 'saving'
    await expect.element(page.getByRole('status')).toHaveTextContent('Saving…')

    save.saving = 'held'
    await expect.element(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    expect(page.getByRole('status').element().textContent).toContain('Not saved yet.')
    await page.getByRole('button', { name: 'Retry' }).click()
    expect(retry).toHaveBeenCalled()
  })

  it('offers the theme switch', async () => {
    render(AppHeader, { save: loaded(), pathname: '/' })

    await expect.element(page.getByRole('button', { name: /^Theme:/ })).toBeVisible()
  })
  describe('season actions', () => {
    it('offer Advance Season for the active club', async () => {
      render(AppHeader, { save: loaded(), pathname: '/' })

      await expect.element(page.getByRole('button', { name: 'Advance Season' })).toBeVisible()
    })

    it('hide Advance Season for a past club', async () => {
      const bundle = newSave()
      bundle.clubs[0].tenure_end = '2027-01-12'
      render(AppHeader, { save: loaded(bundle), pathname: '/' })

      await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
      expect(page.getByRole('button', { name: 'Advance Season' }).query()).toBeNull()
    })

    it('keep a past club’s undo', async () => {
      const bundle = newSave()
      bundle.clubs[0].tenure_end = '2027-01-12'
      const created = season(bundle.clubs[0].id, 2027)
      bundle.seasons.push(created)
      const save = loaded(bundle)
      save.snapshot = snapshotFor(bundle.clubs[0], created)
      render(AppHeader, { save, pathname: '/' })

      await expect
        .element(page.getByRole('button', { name: 'Undo Advance Season: Test United, 2027/28' }))
        .toBeVisible()
    })

    it('show the labelled undo while a snapshot exists, and drop it once there is none', async () => {
      const bundle = newSave()
      const created = season(bundle.clubs[0].id, 2027)
      bundle.seasons.push(created)
      const save = loaded(bundle)
      save.snapshot = snapshotFor(bundle.clubs[0], created)
      render(AppHeader, { save, pathname: '/' })

      const undo = page.getByRole('button', { name: 'Undo Advance Season: Test United, 2027/28' })
      await expect.element(undo).toBeVisible()

      save.snapshot = null
      await expect.element(undo).not.toBeInTheDocument()
    })
  })
})
