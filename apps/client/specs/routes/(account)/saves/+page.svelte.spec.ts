// `/saves` (ADR 0031) over a scripted account and browser store.
import { StorageError, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { goto } from '$app/navigation'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { downloadFile } from '#lib/save/download.ts'
import { exportSave } from '#lib/save/save-file.ts'
import { gone, holds, named, rowOf } from '#specs/lib/save/testing/holds.ts'
import { row } from '#specs/lib/save/testing/rows.ts'
import Page from '../../../../src/routes/(account)/saves/+page.svelte'
import { bootWith, stores } from '../../testing/mock-account-save'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../testing/mock-account-save')).mockAccountSave(importOriginal),
)
const { upload } = vi.hoisted(() => ({ upload: { ask: vi.fn() } }))
vi.mock('#lib/storage/upload.svelte.ts', () => ({ upload }))
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))

const offline = () => new StorageError('unavailable', 'offline')
const button = (name: string) => page.getByRole('button', { name, exact: true })
const dialog = () => page.getByRole('alertdialog')
const inDialog = (name: string) => dialog().getByRole('button', { name, exact: true })
const alert = () => page.getByRole('alert')
const rows = () => page.getByRole('listitem')
const openRow = (name: string) => rows().filter({ hasText: name }).filter({ hasText: 'Open now' })

async function show(account: SaveBundle[], browser: SaveBundle[] = []) {
  await bootWith(activeSave, account, browser)
  await render(Page)
}

/** Two account saves, *First career* open. */
async function showTwo() {
  const first = named('First career')
  const road = named('Road to Europe')
  await show([first, road])
  await expect.element(rows().first()).toBeVisible()
  return { first, road }
}

/** Leave the open save with a change the account won't store. */
async function holdAChange(first: SaveBundle) {
  vi.mocked(stores.account.applyBatch).mockRejectedValue(offline())
  activeSave.edit([{ op: 'update', entity: 'save', row: { ...first.save, name: 'First career' } }])
  await vi.waitFor(() => expect(activeSave.saving).toBe('held'))
}

afterEach(() => {
  vi.mocked(goto).mockClear()
  upload.ask.mockClear()
  vi.mocked(downloadFile).mockClear()
  vi.mocked(stores.account.applyBatch).mockReset()
})

describe('the list', () => {
  it('has a row per save in the account’s order, the open one with only Delete…', async () => {
    await showTwo()

    await expect.element(page.getByText(/^2 of 3 saves\./)).toBeVisible()
    expect(rows().elements()).toHaveLength(2)
    await expect.element(openRow('First career')).toBeVisible()
    expect(button('Open First career').query()).toBeNull()
    await expect.element(button('Delete First career…')).toBeVisible()
    await expect.element(button('Open Road to Europe')).toBeVisible()
    await expect.element(button('Delete Road to Europe…')).toBeVisible()
  })

  it('describes each save, naming the manager once', async () => {
    await bootWith(activeSave, [named('First career')])
    const edited_at = new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString()
    vi.mocked(stores.account.listSaves).mockResolvedValue([
      row({ edited_at }),
      row({ name: 'Sam Okafor', club_name: null, season_label: null, save_type: 'single_club' }),
    ])
    await render(Page)

    await expect
      .element(rows().nth(0))
      .toMatchTextContent('Norwich · 2027/28 · Sam Okafor · FM26 · Journeyman')
    await expect.element(rows().nth(0)).toMatchTextContent('Edited 3 days ago')
    await expect.element(rows().nth(1)).toMatchTextContent('FM26 · Single club')
    expect(rows().nth(1).getByText('Sam Okafor').elements()).toHaveLength(1)
  })

  it('offers Retry when it can’t be loaded', async () => {
    await bootWith(activeSave, [named('First career')])
    vi.mocked(stores.account.listSaves).mockRejectedValueOnce(offline())
    await render(Page)

    await expect.element(alert()).toMatchTextContent('Couldn’t load your saves')
    await button('Retry').click()

    await expect.element(rows()).toMatchTextContent('First career')
  })

  it('says why when the account refused to list them', async () => {
    await bootWith(activeSave, [named('First career')])
    vi.mocked(stores.account.listSaves).mockRejectedValueOnce(
      new StorageError('rate_limited', '', { reason: 'requests', retryAfter: 60 }),
    )
    await render(Page)

    await expect
      .element(alert())
      .toMatchTextContent('That was too much at once Try again in 1 minute.')
  })

  it('goes to setup with no save at all', async () => {
    await show([])

    expect(goto).toHaveBeenCalledExactlyOnceWith('/new', { replaceState: true })
  })
})

describe('keeping the list up to date', () => {
  const focus = () => window.dispatchEvent(new Event('focus'))

  it('lists again on focus, and keeps the list when that fails', async () => {
    const { first } = await showTwo()
    vi.mocked(stores.account.isCurrent).mockResolvedValue(true)
    vi.mocked(stores.account.listSaves).mockResolvedValue([rowOf(first)])
    // Twice, as coming back to a tab can: the last one's answer is shown.
    focus()
    focus()
    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))

    const refused = vi.mocked(stores.account.listSaves).mockRejectedValue(offline())
    refused.mockClear()
    focus()
    await vi.waitFor(() => expect(refused).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve))
    expect(rows().elements()).toHaveLength(1)
    expect(alert().query()).toBeNull()
  })

  it('drops an answer from before a delete', async () => {
    const { first, road } = await showTwo()
    let answer!: (saves: ReturnType<typeof rowOf>[]) => void
    vi.mocked(stores.account.listSaves).mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve)),
    )
    focus()
    await button('Delete Road to Europe…').click()
    await inDialog('Delete save').click()
    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))
    answer([rowOf(first), rowOf(road)])
    await new Promise((resolve) => setTimeout(resolve))

    expect(rows().elements()).toHaveLength(1)
  })

  it('shows a save another device added, once it opens after a delete', async () => {
    const { first } = await showTwo()
    const added = named('From my phone')
    holds(stores.account, [first, added])
    vi.mocked(stores.account.deleteSave).mockImplementation(async () => {
      holds(stores.account, [added])
      return { outcome: 'deleted' }
    })
    await button('Delete First career…').click()
    await inDialog('Delete save').click()

    await expect.element(openRow('From my phone')).toBeVisible()
    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))
  })
})

describe('adding a save', () => {
  it('goes to setup for a new one', async () => {
    await showTwo()

    await expect
      .element(page.getByRole('link', { name: 'New save' }))
      .toHaveAttribute('href', '/new')
  })

  it('refuses both at three saves, saying why', async () => {
    await show([named('One'), named('Two'), named('Three')])

    await expect.element(page.getByText(/^3 of 3 saves\./)).toBeVisible()
    for (const name of ['New save', 'Import save…']) {
      await expect.element(button(name)).toHaveAttribute('aria-disabled', 'true')
      await expect
        .element(button(name))
        .toHaveAccessibleDescription(
          'An account holds up to three saves. Delete one to start or import another.',
        )
    }
  })

  const pick = (contents: string) =>
    userEvent.upload(
      page.elementLocator(document.querySelector('input[type=file]')!),
      new File([contents], 'save.fmsp.json', { type: 'application/json' }),
    )

  it('imports a file beside the others, under a free name, asking nothing', async () => {
    await showTwo()
    // The button opens the picker the test fills.
    const opened = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    await button('Import save…').click()
    expect(opened).toHaveBeenCalledOnce()
    opened.mockRestore()

    await pick(exportSave(named('First career'), new Date()).contents)

    await vi.waitFor(() => expect(goto).toHaveBeenCalled())
    expect(dialog().query()).toBeNull()
    expect(activeSave.current?.document.save.name).toBe('First career (2)')
    expect(stores.account.deleteSave).not.toHaveBeenCalled()
  })

  it('says what is wrong with a file it can’t read', async () => {
    await showTwo()

    await pick('not json')

    await expect.element(alert()).toMatchTextContent('This file can’t be imported:')
  })

  it('words a refusal by its reason', async () => {
    await showTwo()
    vi.mocked(stores.account.checkCapacity).mockRejectedValue(
      new StorageError('full', '', { reason: 'bytes' }),
    )

    await pick(exportSave(named('Third'), new Date()).contents)

    await expect.element(alert()).toMatchTextContent('There isn’t room for this save')
    expect(stores.account.createSave).not.toHaveBeenCalled()
  })

  it('is refused while the open save has changes to store', async () => {
    const { first } = await showTwo()
    await holdAChange(first)

    await pick(exportSave(named('Third'), new Date()).contents)

    await expect
      .element(alert())
      .toMatchTextContent('Changes to “First career” haven’t been saved yet')
  })
})

describe('opening a save', () => {
  it('opens it and goes to the depth chart', async () => {
    const { road } = await showTwo()

    await button('Open Road to Europe').click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledExactlyOnceWith('/'))
    expect(activeSave.current?.document.save.id).toBe(road.save.id)
    expect(stores.account.setActiveSave).toHaveBeenCalledWith(road.save.id)
  })

  it('shows its progress, and opens one at a time', async () => {
    await showTwo()
    let answer!: (error: unknown) => void
    vi.mocked(stores.account.loadSave).mockReturnValue(new Promise((_, no) => (answer = no)))
    await button('Open Road to Europe').click()

    await expect.element(page.getByRole('status')).toMatchTextContent('Opening “Road to Europe”…')
    await button('Opening…').click({ force: true })
    expect(vi.mocked(stores.account.loadSave).mock.calls.length).toBe(2)
    answer(offline())

    await expect.element(alert()).toBeVisible()
  })

  it('keeps the old save open when the load fails, and offers Retry', async () => {
    await showTwo()
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(offline())
    await button('Open Road to Europe').click()

    await expect
      .element(alert())
      .toMatchTextContent(
        'Couldn’t open “Road to Europe” “First career” is still open. Check your connection and try again.',
      )
    await button('Retry').click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
  })

  it('says why when the account gave a reason', async () => {
    await showTwo()
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(
      new StorageError('rate_limited', '', { reason: 'read_bytes' }),
    )
    await button('Open Road to Europe').click()

    await expect.element(alert()).toMatchTextContent('You’ve opened saves too many times today')
  })

  it('drops the row of a save deleted on another device', async () => {
    const { first } = await showTwo()
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(gone())
    vi.mocked(stores.account.listSaves).mockResolvedValue([rowOf(first)])
    await button('Open Road to Europe').click()

    await expect
      .element(alert())
      .toMatchTextContent('“Road to Europe” was deleted on another device')
    expect(rows().elements()).toHaveLength(1)
    expect(button('Retry').query()).toBeNull()
  })

  it('is refused while the old save has changes to store: retry, or discard them', async () => {
    const { first, road } = await showTwo()
    await holdAChange(first)
    await button('Open Road to Europe').click()

    await expect
      .element(alert())
      .toMatchTextContent('Retry or discard them to open “Road to Europe”.')
    await button('Discard changes…').click()
    await expect.element(dialog()).toMatchTextContent('Discard your unsaved changes?')
    expect(activeSave.current?.document.save.id).toBe(first.save.id)
    await inDialog('Cancel').click()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(activeSave.saving).toBe('held')
    await button('Discard changes…').click()
    await inDialog('Discard and open').click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(activeSave.current?.document.save.id).toBe(road.save.id)
  })
})

describe('with a save only this browser has', () => {
  const local = () => named('On this laptop')

  it('opens and adds nothing, and names both ways through', async () => {
    await show([named('Road to Europe')], [local()])

    await expect.element(page.getByRole('heading', { name: 'Only in this browser' })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: 'In your account' })).toBeVisible()
    await expect.element(button('Open Road to Europe')).toHaveAttribute('aria-disabled', 'true')
    await expect
      .element(button('Open Road to Europe'))
      .toHaveAccessibleDescription(
        '1 of 3 saves in your account. Upload or delete the save above to open one of these.',
      )
    for (const name of ['New save', 'Import save…']) {
      await expect
        .element(button(name))
        .toHaveAccessibleDescription(
          'Upload or delete the save above before you start or import another.',
        )
    }
    await expect
      .element(button('Upload On this laptop'))
      .toHaveAccessibleDescription('Upload it to keep it in your account.')
  })

  it('uploads it from its row', async () => {
    await show([named('Road to Europe')], [local()])
    await button('Upload On this laptop').click()

    expect(upload.ask).toHaveBeenCalledTimes(1)
  })

  it('moves it to the account’s list once it is uploaded', async () => {
    await show([named('Road to Europe')], [local()])
    await expect.element(button('Upload On this laptop')).toBeVisible()
    const uploaded = named('On this laptop')
    await activeSave.lend(async (browser, saveId) => {
      await stores.account.createSave(uploaded, 'batch')
      await browser.deleteSave(saveId, 7)
      await activeSave.openUploaded(uploaded.save.id)
    })

    await expect.element(openRow('On this laptop')).toBeVisible()
    await expect.element(page.getByText(/^2 of 3 saves\./)).toBeVisible()
    expect(page.getByText('Only in this browser').query()).toBeNull()
    await expect.element(button('Open Road to Europe')).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('is still there, and can be deleted, when the account can’t be reached', async () => {
    await bootWith(activeSave, [], [local()])
    vi.mocked(stores.account.listSaves).mockRejectedValue(offline())
    await render(Page)

    await expect.element(alert()).toMatchTextContent('Couldn’t load your saves')
    await button('Delete On this laptop…').click()
    await expect.element(dialog()).toMatchTextContent('This is the save you have open. Cancel')
    await inDialog('Delete save').click()

    // The app offers Retry in place of the page now (the root layout's spec).
    await vi.waitFor(() => expect(activeSave.cantReach).toBe(true))
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(page.getByText('Only in this browser').query()).toBeNull()
  })

  it('says a full account has no room for it', async () => {
    await show([named('One'), named('Two'), named('Three')], [local()])

    await expect
      .element(button('Upload On this laptop'))
      .toHaveAccessibleDescription(
        'Your account already holds three saves. Delete one to upload this.',
      )
    await expect.element(button('Upload On this laptop')).toHaveAttribute('aria-disabled', 'true')
    // Playwright won't click it, but a user can.
    ;(button('Upload On this laptop').element() as HTMLElement).click()
    expect(upload.ask).not.toHaveBeenCalled()
  })

  it('deletes it from this browser, then opens the account’s', async () => {
    await show([named('Road to Europe')], [local()])
    await button('Delete On this laptop…').click()

    await expect.element(dialog()).toMatchTextContent('will be deleted from this browser.')
    await expect.element(dialog()).toMatchTextContent('“Road to Europe” will open next.')
    await inDialog('Delete save').click()

    await expect.element(openRow('Road to Europe')).toBeVisible()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(stores.account.deleteSave).not.toHaveBeenCalled()
    expect(activeSave.mode).toBe('account')
  })
})

describe('deleting a save', () => {
  it('loads it, names what will be lost, and sends its revision', async () => {
    const { road } = await showTwo()
    await button('Delete Road to Europe…').click()

    await expect.element(dialog()).toMatchTextContent('“Road to Europe”')
    await expect.element(dialog().getByText(/ with \d+ players? and /)).toBeVisible()
    await inDialog('Delete save').click()

    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(stores.account.deleteSave).toHaveBeenCalledWith(road.save.id, 7)
    expect(rows().elements()).toHaveLength(1)
    await vi.waitFor(() =>
      expect(document.activeElement).toBe(page.getByRole('heading', { name: 'Saves' }).element()),
    )
  })

  it('can’t delete or export it until it has loaded', async () => {
    await showTwo()
    vi.mocked(stores.account.loadSave).mockReturnValueOnce(new Promise(() => {}))
    await button('Delete Road to Europe…').click()

    await expect.element(dialog().getByText('Loading this save…')).toBeVisible()
    await expect.element(inDialog('Delete save')).toBeDisabled()
    await expect.element(inDialog('Export it first')).toBeDisabled()
    await inDialog('Cancel').click()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
  })

  it('ignores a load that lands after the dialog closed', async () => {
    await showTwo()
    const answers: { yes: (value: never) => void; no: (error: unknown) => void }[] = []
    vi.mocked(stores.account.loadSave).mockImplementation(
      () => new Promise((yes, no) => answers.push({ yes, no })),
    )
    for (let index = 0; index < 2; index++) {
      await button('Delete Road to Europe…').click()
      await inDialog('Cancel').click()
      await vi.waitFor(() => expect(dialog().query()).toBeNull())
    }
    answers[0].yes({ revision: 1, document: named('Late') } as never)
    answers[1].no(offline())

    await expect.element(button('Delete Road to Europe…')).toBeVisible()
    expect(alert().query()).toBeNull()
  })

  it('offers Try again when it won’t load', async () => {
    await showTwo()
    vi.mocked(stores.account.loadSave)
      .mockRejectedValueOnce(offline())
      .mockRejectedValueOnce(new StorageError('rate_limited', '', { reason: 'read_bytes' }))
    await button('Delete Road to Europe…').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('Couldn’t load this save, so it can’t be exported or deleted yet.')
    await inDialog('Try again').click()
    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('You’ve opened saves too many times today')
    await inDialog('Try again').click()

    await expect.element(inDialog('Delete save')).toBeEnabled()
    await expect.element(inDialog('Export it first')).toBeVisible()
  })

  it('exports it first, naming the file sent', async () => {
    await showTwo()
    await button('Delete Road to Europe…').click()
    await inDialog('Export it first').click()

    const { name } = vi.mocked(downloadFile).mock.calls[0][0]
    await expect.element(dialog()).toMatchTextContent(`Sent ${name} to your browser.`)
    await expect.element(inDialog('Export again')).toBeVisible()
  })

  it('can’t be cancelled once sent; unconfirmed, it can be tried again', async () => {
    await showTwo()
    let answer!: (error: unknown) => void
    vi.mocked(stores.account.deleteSave).mockReturnValueOnce(new Promise((_, no) => (answer = no)))
    await button('Delete Road to Europe…').click()
    await inDialog('Delete save').click()

    await expect.element(inDialog('Deleting…')).toBeDisabled()
    await expect.element(inDialog('Cancel')).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).toBeVisible()
    answer(offline())

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('Couldn’t confirm that this save was deleted.')
    await inDialog('Delete save').click()
    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))
  })

  it.each(['First career', 'Road to Europe'])(
    'says when to try again when a rate limit stops it (%s)',
    async (name) => {
      await showTwo()
      vi.mocked(stores.account.deleteSave).mockRejectedValueOnce(
        new StorageError('rate_limited', '', { reason: 'requests', retryAfter: 60 }),
      )
      await button(`Delete ${name}…`).click()
      await inDialog('Delete save').click()

      const problem = dialog().getByRole('alert')
      await expect
        .element(problem)
        .toMatchTextContent('That was too much at once. Try again in 1 minute.')
      await expect.element(problem).not.toMatchTextContent('Check your connection')
    },
  )

  it('deletes nothing when it changed elsewhere, and shows it as it is now', async () => {
    const { road } = await showTwo()
    await button('Delete Road to Europe…').click()
    await expect.element(inDialog('Delete save')).toBeEnabled()
    vi.mocked(stores.account.deleteSave).mockResolvedValueOnce({ outcome: 'conflict', revision: 9 })
    vi.mocked(stores.account.loadSave).mockResolvedValueOnce({
      revision: 9,
      document: { ...road, save: { ...road.save, name: 'Renamed' } },
    })
    await inDialog('Delete save').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('This save has changed since you opened it, so nothing was deleted.')
    await expect.element(dialog()).toMatchTextContent('“Renamed”')
    await inDialog('Delete save').click()
    await vi.waitFor(() =>
      expect(stores.account.deleteSave).toHaveBeenLastCalledWith(road.save.id, 9),
    )
  })

  it('takes a save already gone as deleted', async () => {
    const { first } = await showTwo()
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(gone())
    vi.mocked(stores.account.listSaves).mockResolvedValue([rowOf(first)])
    await button('Delete Road to Europe…').click()

    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))
    expect(dialog().query()).toBeNull()
  })

  it('takes a save gone since it was opened as deleted', async () => {
    const { first } = await showTwo()
    await button('Delete Road to Europe…').click()
    await expect.element(inDialog('Delete save')).toBeEnabled()
    vi.mocked(stores.account.deleteSave).mockResolvedValueOnce({ outcome: 'conflict', revision: 9 })
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(gone())
    vi.mocked(stores.account.listSaves).mockResolvedValue([rowOf(first)])
    await inDialog('Delete save').click()

    await vi.waitFor(() => expect(rows().elements()).toHaveLength(1))
    expect(dialog().query()).toBeNull()
  })

  it('says a changed save couldn’t be loaded again', async () => {
    await showTwo()
    await button('Delete Road to Europe…').click()
    await expect.element(inDialog('Delete save')).toBeEnabled()
    vi.mocked(stores.account.deleteSave).mockResolvedValueOnce({ outcome: 'conflict', revision: 9 })
    vi.mocked(stores.account.loadSave).mockRejectedValueOnce(offline())
    await inDialog('Delete save').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('Couldn’t load this save, so it can’t be exported or deleted yet.')
    await expect.element(inDialog('Delete save')).toBeDisabled()
  })

  it('says what opens after the open save, and stays here', async () => {
    const { first } = await showTwo()
    await button('Delete First career…').click()

    await expect
      .element(dialog())
      .toMatchTextContent('This is the save you have open. “Road to Europe” will open next.')
    await inDialog('Delete save').click()

    await expect.element(openRow('Road to Europe')).toBeVisible()
    expect(rows().elements()).toHaveLength(1)
    expect(stores.account.deleteSave).toHaveBeenCalledWith(first.save.id, 7)
    expect(goto).not.toHaveBeenCalled()
  })

  it('goes to setup after the last one', async () => {
    await show([named('First career')])
    await button('Delete First career…').click()

    await expect.element(dialog()).toMatchTextContent('You’ll go to setup next.')
    await inDialog('Delete save').click()

    await vi.waitFor(() =>
      expect(goto).toHaveBeenCalledExactlyOnceWith('/new', { replaceState: true }),
    )
  })
})
