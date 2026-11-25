import { page } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import { ENTITY_SCHEMAS, type SaveBundle } from '@thoross/fm-squad-planner-shared'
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

  it('draws with no club named while none is active', async () => {
    const bundle = newSave()
    bundle.save.active_club_id = null
    render(AppHeader, { save: loaded(bundle), pathname: '/' })

    await expect.element(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()
    expect(page.getByText('Test United').query()).toBeNull()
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
      .element(page.getByRole('menuitem', { name: 'Import' }))
      .toHaveAttribute('href', '/import')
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

      await expect.element(page.getByText('You left Test United on 12 Jan 2027')).toBeVisible()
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

  describe('clubs', () => {
    /** A journeyman save: the fixture's club, now left, then two more. */
    function journeyman(): { bundle: SaveBundle; ids: Record<string, string> } {
      const bundle = newSave()
      bundle.save.save_type = 'journeyman'
      bundle.clubs[0].tenure_end = '2027-01-12'
      const ids: Record<string, string> = { 'Test United': bundle.clubs[0].id }
      for (const [name, start, end] of [
        ['Oldham', '2020-07-01', '2021-06-01'],
        ['Now City', '2027-01-13', null],
      ] as const) {
        const club = ENTITY_SCHEMAS.club.parse({
          id: crypto.randomUUID(),
          save_id: bundle.save.id,
          name,
          tenure_start: start,
          tenure_end: end,
        })
        bundle.clubs.push(club)
        ids[name] = club.id
      }
      return { bundle, ids }
    }

    it('hides the club switcher in a single-club save, offering take over in the save menu', async () => {
      render(AppHeader, { save: loaded(), pathname: '/' })

      expect(page.getByRole('button', { name: 'Test United' }).query()).toBeNull()
      await page.getByRole('button', { name: 'Save menu' }).click()
      await page.getByRole('menuitem', { name: 'Take over a new club…' }).click()

      const dialog = page.getByRole('dialog', { name: 'Take over a new club' })
      await expect.element(dialog.getByText(/makes it a journeyman save/)).toBeVisible()
    })

    it('makes the club name the switcher in a journeyman save', async () => {
      render(AppHeader, { save: loaded(journeyman().bundle), pathname: '/' })

      await expect
        .element(page.getByRole('button', { name: 'Test United', exact: true }))
        .toHaveAttribute('aria-haspopup', 'menu')
      const text = page.getByRole('banner').element().textContent!.replace(/\s+/g, ' ')
      expect(text).toContain('Test United ▾ · 2026/27')
    })

    it('lists a journeyman’s clubs, current first, then take over', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = ids['Test United']
      render(AppHeader, { save: loaded(bundle), pathname: '/' })

      await page.getByRole('button', { name: 'Test United', exact: true }).click()

      const items = page.getByRole('menuitemradio')
      expect(items.elements().map((item) => item.textContent?.trim())).toEqual([
        'Now City',
        'Test United',
        'Oldham',
      ])
      await expect
        .element(page.getByRole('menuitemradio', { name: 'Test United' }))
        .toHaveAttribute('aria-checked', 'true')
      await expect
        .element(page.getByRole('menuitem', { name: 'Take over a new club…' }))
        .toBeVisible()
    })

    it('switches club as one edit to the save’s pointer, closing the menu', async () => {
      const { bundle, ids } = journeyman()
      const save = loaded(bundle)
      const edit = vi.spyOn(save, 'edit').mockReturnValue({ ok: true })
      render(AppHeader, { save, pathname: '/' })

      await page.getByRole('button', { name: 'Test United', exact: true }).click()
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()

      await expect
        .element(page.getByRole('menuitemradio', { name: 'Oldham' }))
        .not.toBeInTheDocument()
      expect(edit).toHaveBeenCalledTimes(1)
      expect(edit.mock.calls[0][0]).toEqual([
        { op: 'update', entity: 'save', row: { ...bundle.save, active_club_id: ids.Oldham } },
      ])
    })

    it('says so when a switch is refused while the save reloads, until one goes through', async () => {
      const { bundle } = journeyman()
      const save = loaded(bundle)
      const edit = vi.spyOn(save, 'edit').mockReturnValue({ ok: false, reason: 'reloading' })
      render(AppHeader, { save, pathname: '/' })

      await page.getByRole('button', { name: 'Test United', exact: true }).click()
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('Your save is reloading. Switch club again in a moment.')

      edit.mockReturnValue({ ok: true })
      await page.getByRole('button', { name: 'Test United', exact: true }).click()
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()
      await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    })

    it('shows what the save refuses in a switch', async () => {
      const { bundle } = journeyman()
      const save = loaded(bundle)
      vi.spyOn(save, 'edit').mockReturnValue({
        ok: false,
        reason: 'invalid',
        rejections: [{ message: 'That club is not in this save.' } as never],
      })
      render(AppHeader, { save, pathname: '/' })

      await page.getByRole('button', { name: 'Test United', exact: true }).click()
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('That club is not in this save.')
    })

    it('does nothing when the active club is picked again', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = ids['Now City']
      const save = loaded(bundle)
      const edit = vi.spyOn(save, 'edit')
      render(AppHeader, { save, pathname: '/' })

      await page.getByRole('button', { name: 'Now City', exact: true }).click()
      await page.getByRole('menuitemradio', { name: 'Now City' }).click()

      expect(edit).not.toHaveBeenCalled()
    })

    it('checks no club when none is active, and switches to the one picked', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = null
      const save = loaded(bundle)
      const edit = vi.spyOn(save, 'edit').mockReturnValue({ ok: true })
      render(AppHeader, { save, pathname: '/' })

      await page.getByRole('button', { name: 'Clubs', exact: true }).click()
      expect(
        page
          .getByRole('menuitemradio')
          .elements()
          .map((item) => item.getAttribute('aria-checked')),
      ).toEqual(['false', 'false', 'false'])
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()

      expect(edit.mock.calls[0][0]).toEqual([
        { op: 'update', entity: 'save', row: { ...bundle.save, active_club_id: ids.Oldham } },
      ])
    })

    it('keeps take over out of a journeyman’s save menu', async () => {
      render(AppHeader, { save: loaded(journeyman().bundle), pathname: '/' })

      await page.getByRole('button', { name: 'Save menu' }).click()

      await expect.element(page.getByRole('menuitem', { name: 'New save' })).toBeVisible()
      expect(page.getByRole('menuitem', { name: 'Take over a new club…' }).query()).toBeNull()
    })

    it('opens take over from the switcher, with no confirm step, and closes it', async () => {
      const { bundle } = journeyman()
      render(AppHeader, { save: loaded(bundle), pathname: '/' })

      await page.getByRole('button', { name: 'Test United', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Take over a new club…' }).click()

      const dialog = page.getByRole('dialog', { name: 'Take over a new club' })
      await expect.element(dialog.getByLabelText('Club name')).toBeVisible()

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect.element(dialog).not.toBeInTheDocument()
    })

    it('says when the manager left the active club', async () => {
      const bundle = newSave()
      bundle.clubs[0].tenure_end = '2027-01-12'
      render(AppHeader, { save: loaded(bundle), pathname: '/' })

      await expect.element(page.getByText('You left Test United on 12 Jan 2027')).toBeVisible()
    })

    it('shows no banner while the manager is in post', async () => {
      render(AppHeader, { save: loaded(), pathname: '/' })

      await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
      expect(page.getByText(/You left/).query()).toBeNull()
    })
  })
})
