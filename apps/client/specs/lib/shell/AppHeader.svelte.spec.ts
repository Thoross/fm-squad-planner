import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { ENTITY_SCHEMAS, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { ActiveSave, EditResult } from '#lib/save/active-save.svelte.ts'
import AppHeader from '#lib/shell/AppHeader.svelte'
import { session } from '#lib/auth/session.svelte.ts'
import { season, snapshotFor } from '../storage/testing/fixtures'
import { newSave } from '#specs/fixtures/newSave.ts'
import { loaded } from '#specs/fixtures/loaded.ts'

const { goto, upload } = vi.hoisted(() => ({
  goto: vi.fn(() => Promise.resolve()),
  upload: { offered: false, ask: vi.fn() },
}))
vi.mock('$app/navigation', () => ({ goto }))
vi.mock('#lib/storage/upload.svelte.ts', () => ({ upload }))

async function renderHeader(save = loaded(), pathname = '/') {
  await render(AppHeader, { save, pathname })
}

function pastClub() {
  const bundle = newSave()
  bundle.clubs[0].tenure_end = '2027-01-12'
  return bundle
}

function withUndo(bundle = newSave()) {
  const club = bundle.clubs[0]
  const created = season(club.id, 2027)
  bundle.seasons.push(created)
  const save = loaded(bundle)
  save.snapshot = snapshotFor(club, created)
  return save
}

const undoSeasonButton = () => page.getByRole('button', { name: 'Undo Advance Season: 2027/28' })

async function openMenu(name: string) {
  await page.getByRole('button', { name, exact: true }).click()
}

async function chooseClub(name: string) {
  await openMenu('Clubs…')
  await page.getByRole('menuitemradio', { name }).click()
}

async function openTakeOver(menu: string) {
  await openMenu(menu)
  await page.getByRole('menuitem', { name: 'Take over a new club…' }).click()
  return page.getByRole('dialog', { name: 'Take over a new club' })
}

describe('the shell header', () => {
  it('names the club and the active season', async () => {
    await renderHeader()

    await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
  })

  it('names the club alone when it has no active season', async () => {
    const bundle = newSave()
    bundle.clubs[0].active_season_id = null
    await renderHeader(loaded(bundle))

    await expect.element(page.getByText('Test United', { exact: true })).toBeVisible()
  })

  it('draws with no club named while none is active', async () => {
    const bundle = newSave()
    bundle.save.active_club_id = null
    await renderHeader(loaded(bundle))

    await expect.element(page.getByRole('navigation', { name: 'Screens' })).toBeVisible()
    expect(page.getByText('Test United').query()).toBeNull()
  })

  it('navigates between screens, marking the current one', async () => {
    await renderHeader(loaded(), '/squad')

    const nav = page.getByRole('navigation', { name: 'Screens' })
    const links = nav.getByRole('link')
    await expect.element(links.nth(0)).toHaveAccessibleName('Depth chart')
    expect(links.elements().map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/squad',
      '/registration',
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
    await renderHeader()

    await openMenu('Save menu')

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
    await renderHeader(save)
    expect(document.querySelector('[role="status"]')).toBeNull()

    save.saving = 'saving'
    await expect.element(page.getByRole('status')).toHaveTextContent('Saving…')

    save.saving = 'held'
    await expect.element(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    expect(page.getByRole('status').element().textContent).toContain('Not saved yet.')
    await page.getByRole('button', { name: 'Retry' }).click()
    expect(retry).toHaveBeenCalled()

    save.heldBy = { title: 'That was too many changes at once', text: 'Try again in 1 minute.' }
    await expect
      .element(page.getByRole('status'))
      .toMatchTextContent(
        'Not saved yet. That was too many changes at once. Try again in 1 minute.',
      )
  })

  it('offers the theme switch', async () => {
    await renderHeader()

    await expect.element(page.getByRole('button', { name: /^Theme:/ })).toBeVisible()
  })
  describe('season actions', () => {
    it('offer Advance Season for the active club', async () => {
      await renderHeader()

      await expect.element(page.getByRole('button', { name: 'Advance Season' })).toBeVisible()
    })

    it('hide Advance Season for a past club', async () => {
      await renderHeader(loaded(pastClub()))

      await expect.element(page.getByText('You left Test United on 12 Jan 2027')).toBeVisible()
      expect(page.getByRole('button', { name: 'Advance Season' }).query()).toBeNull()
    })

    it('keep a past club’s undo', async () => {
      await renderHeader(withUndo(pastClub()))

      await expect.element(undoSeasonButton()).toBeVisible()
    })

    it('show the labelled undo while a snapshot exists, and drop it once there is none', async () => {
      const save = withUndo()
      await renderHeader(save)

      const undo = undoSeasonButton()
      await expect.element(undo).toBeVisible()

      save.snapshot = null
      await expect.element(undo).not.toBeInTheDocument()
    })
  })

  describe('clubs', () => {
    /** A journeyman save: the fixture's club, now left, then two more. */
    function journeyman(): { bundle: SaveBundle; ids: Record<string, string> } {
      const bundle = pastClub()
      bundle.save.save_type = 'journeyman'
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

    async function mockClubSwitch(save: ActiveSave, result: EditResult) {
      const edit = vi.spyOn(save, 'edit').mockReturnValue(result)
      await renderHeader(save)
      return edit
    }

    function switchClubEdit(bundle: SaveBundle, active_club_id: string) {
      return [{ op: 'update', entity: 'save', row: { ...bundle.save, active_club_id } }]
    }

    it('hides the club switcher in a single-club save, offering take over in the save menu', async () => {
      await renderHeader()

      expect(page.getByRole('button', { name: 'Clubs…' }).query()).toBeNull()
      const dialog = await openTakeOver('Save menu')
      await expect.element(dialog.getByText(/makes it a journeyman save/)).toBeVisible()
    })

    it('opens the club picker from Clubs…, after the club and season, in a journeyman save', async () => {
      await renderHeader(loaded(journeyman().bundle))

      await expect
        .element(page.getByRole('button', { name: 'Clubs…', exact: true }))
        .toHaveAttribute('aria-haspopup', 'menu')
      const text = page.getByRole('banner').element().textContent!.replace(/\s+/g, ' ')
      // The club name stays; the button closes the context line, after any banner.
      expect(text).toMatch(/^\s*Test United · 2026\/27 (You left [^.]+ )?Clubs… Depth chart/)
    })

    it('lists a journeyman’s clubs, current first, then take over', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = ids['Test United']
      await renderHeader(loaded(bundle))

      await openMenu('Clubs…')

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
      const edit = await mockClubSwitch(loaded(bundle), { ok: true })

      await chooseClub('Oldham')

      await expect
        .element(page.getByRole('menuitemradio', { name: 'Oldham' }))
        .not.toBeInTheDocument()
      expect(edit).toHaveBeenCalledTimes(1)
      expect(edit.mock.calls[0][0]).toEqual(switchClubEdit(bundle, ids.Oldham))
    })

    it('says so when a switch is refused while the save reloads, until one goes through', async () => {
      const { bundle } = journeyman()
      const edit = await mockClubSwitch(loaded(bundle), { ok: false, reason: 'reloading' })

      await chooseClub('Oldham')
      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('Your save is reloading. Switch club again in a moment.')

      edit.mockReturnValue({ ok: true })
      await chooseClub('Oldham')
      await expect.element(page.getByRole('alert')).not.toBeInTheDocument()
    })

    it('shows what the save refuses in a switch', async () => {
      const { bundle } = journeyman()
      await mockClubSwitch(loaded(bundle), {
        ok: false,
        reason: 'invalid',
        rejections: [{ message: 'That club is not in this save.' } as never],
      })
      await chooseClub('Oldham')

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent('That club is not in this save.')
    })

    it('does nothing when the active club is picked again', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = ids['Now City']
      const save = loaded(bundle)
      const edit = vi.spyOn(save, 'edit')
      await renderHeader(save)

      await chooseClub('Now City')

      expect(edit).not.toHaveBeenCalled()
    })

    it('checks no club when none is active, and switches to the one picked', async () => {
      const { bundle, ids } = journeyman()
      bundle.save.active_club_id = null
      const edit = await mockClubSwitch(loaded(bundle), { ok: true })

      await openMenu('Clubs…')
      expect(
        page
          .getByRole('menuitemradio')
          .elements()
          .map((item) => item.getAttribute('aria-checked')),
      ).toEqual(['false', 'false', 'false'])
      await page.getByRole('menuitemradio', { name: 'Oldham' }).click()

      expect(edit.mock.calls[0][0]).toEqual(switchClubEdit(bundle, ids.Oldham))
    })

    it('keeps take over out of a journeyman’s save menu', async () => {
      await renderHeader(loaded(journeyman().bundle))

      await openMenu('Save menu')

      await expect.element(page.getByRole('menuitem', { name: 'New save' })).toBeVisible()
      expect(page.getByRole('menuitem', { name: 'Take over a new club…' }).query()).toBeNull()
    })

    it('opens take over from the switcher, with no confirm step, and closes it', async () => {
      const { bundle } = journeyman()
      await renderHeader(loaded(bundle))

      const dialog = await openTakeOver('Clubs…')
      await expect.element(dialog.getByLabelText('Club name')).toBeVisible()

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect.element(dialog).not.toBeInTheDocument()
    })

    it('says when the manager left the active club', async () => {
      await renderHeader(loaded(pastClub()))

      await expect.element(page.getByText('You left Test United on 12 Jan 2027')).toBeVisible()
    })

    it('shows no banner while the manager is in post', async () => {
      await renderHeader()

      await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
      expect(page.getByText(/You left/).query()).toBeNull()
    })
  })
})

describe('the account entries', () => {
  afterEach(() => {
    session.status = { kind: 'signed-out' }
    session.unreachable = false
    upload.offered = false
    vi.restoreAllMocks()
  })

  it('offers sign-in from the menu, coming back to this screen', async () => {
    const signIn = vi.spyOn(session, 'signIn').mockResolvedValue()
    await renderHeader(loaded(), '/squad')
    await openMenu('Save menu')
    await page.getByRole('menuitem', { name: 'Sign in / sign up' }).click()

    expect(signIn).toHaveBeenCalledExactlyOnceWith('/squad')
  })

  it.each([
    ['unavailable', false, "Accounts aren't available on this site"],
    ['restoring', false, 'Checking your account…'],
    ['restoring', true, "Can't reach your account right now"],
  ] as const)('says why not when %s (unreachable: %s)', async (kind, unreachable, text) => {
    session.status = { kind }
    session.unreachable = unreachable
    const retry = vi.spyOn(session, 'retry').mockResolvedValue()
    await renderHeader()
    await openMenu('Save menu')

    await expect.element(page.getByText(text, { exact: true })).toBeVisible()
    expect(page.getByRole('menuitem', { name: 'Sign in / sign up' }).query()).toBeNull()
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('offers the list of saves in place of sign-in once signed in', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: 'sam@example.com' }
    await renderHeader()
    await openMenu('Save menu')

    await expect
      .element(page.getByRole('menuitem', { name: 'Saves', exact: true }))
      .toHaveAttribute('href', '/saves')
    await expect.element(page.getByRole('menuitem', { name: 'Sign out' })).toBeVisible()
    for (const name of ['Sign in / sign up', 'Upload']) {
      expect(page.getByRole('menuitem', { name }).query()).toBeNull()
    }
  })

  describe('over a save only this browser has', () => {
    const openSignedIn = async (save = loaded()) => {
      session.status = { kind: 'signed-in', userId: 'kp_sam', email: 'sam@example.com' }
      upload.offered = true
      await renderHeader(save, '/squad')
      await openMenu('Save menu')
    }

    it('offers Upload', async () => {
      await openSignedIn()
      await page.getByRole('menuitem', { name: 'Upload' }).click()

      expect(upload.ask).toHaveBeenCalledTimes(1)
    })

    it('signs out from the planner, once its changes are stored', async () => {
      const save = loaded()
      const store = Promise.withResolvers<void>()
      vi.spyOn(save, 'settled').mockReturnValue(store.promise)
      const signOut = vi.spyOn(session, 'signOut').mockResolvedValue()
      await openSignedIn(save)
      await page.getByRole('menuitem', { name: 'Sign out' }).click()

      await vi.waitFor(() => expect(save.settled).toHaveBeenCalled())
      expect(goto).not.toHaveBeenCalled()
      expect(signOut).not.toHaveBeenCalled()
      store.resolve()

      await vi.waitFor(() => expect(signOut).toHaveBeenCalledTimes(1))
      expect(goto).toHaveBeenCalledExactlyOnceWith('/')
      expect(goto.mock.invocationCallOrder[0]).toBeLessThan(signOut.mock.invocationCallOrder[0])
    })
  })
})
