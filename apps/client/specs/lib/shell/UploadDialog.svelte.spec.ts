import { formatRejection, validateSave } from '@thoross/fm-squad-planner-shared'
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import UploadDialog from '#lib/shell/UploadDialog.svelte'
import type { UploadFailure, UploadStep } from '#lib/storage/upload.svelte.ts'
import { loaded } from '#specs/fixtures/loaded.ts'
import { newSave } from '#specs/fixtures/newSave.ts'
import { snapshotFor } from '#specs/lib/storage/testing/fixtures.ts'

const show = async (step: UploadStep, save = loaded()) => {
  const upload = $state({ step, showing: true, accept: vi.fn(), dismiss: vi.fn() })
  await render(UploadDialog, { upload, save })
  return upload
}

const asking = (room: Extract<UploadStep, { kind: 'asking' }>['room'] = 'yes'): UploadStep => ({
  kind: 'asking',
  room,
})
const sending: UploadStep = {
  kind: 'sending',
  name: 'Test Manager (2)',
  resuming: false,
  stillTrying: false,
}
const failed = (failure: Partial<UploadFailure> = {}): UploadStep => ({
  kind: 'failed',
  failure: { title: 'Couldn’t reach the server', next: 'retry', ...failure },
})

const dialog = page.getByRole('alertdialog')
const button = (name: string) => dialog.getByRole('button', { name })
const buttons = () =>
  dialog
    .getByRole('button')
    .elements()
    .map((element) => element.textContent?.trim())

describe('the upload prompt', () => {
  it('names the save, its club, season and players, and offers both answers', async () => {
    const upload = await show(asking())

    await expect.element(dialog).toHaveAccessibleName('Upload this save to your account?')
    await expect.element(dialog.getByText('Test Manager', { exact: true })).toBeVisible()
    await expect.element(dialog.getByText('Test United · 2026/27 · 2 players')).toBeVisible()
    expect(dialog.getByText(/undo/i).query()).toBeNull()
    expect(buttons()).toEqual(['Keep in this browser', 'Upload'])

    await button('Upload').click()
    expect(upload.accept).toHaveBeenCalledOnce()
    expect(upload.dismiss).not.toHaveBeenCalled()

    await button('Keep in this browser').click()
    expect(upload.dismiss).toHaveBeenCalledOnce()
  })

  it('leaves out a season the club hasn’t got, and counts one player', async () => {
    const bundle = newSave()
    bundle.clubs[0]!.active_season_id = null
    bundle.players.pop()
    await show(asking(), loaded(bundle))

    await expect.element(dialog.getByText('Test United · 1 player', { exact: true })).toBeVisible()
  })

  it('says the undo stays behind', async () => {
    const save = loaded()
    const { clubs, seasons } = save.current!.document
    save.snapshot = snapshotFor(clubs[0]!, seasons[0]!)
    await show(asking(), save)

    await expect
      .element(
        dialog.getByText('Your undo for Test United → 2026/27 won’t carry over to your account.'),
      )
      .toBeVisible()
  })

  it('takes Escape as Keep, and nothing from a stray Enter', async () => {
    const upload = await show(asking())
    await expect.element(dialog).toHaveFocus()

    await userEvent.keyboard('{Enter}')
    expect(upload.accept).not.toHaveBeenCalled()
    expect(upload.dismiss).not.toHaveBeenCalled()

    await userEvent.keyboard('{Escape}')
    expect(upload.dismiss).toHaveBeenCalledOnce()
  })

  it('holds Upload until the account answers', async () => {
    const upload = await show(asking('checking'))

    await expect
      .element(dialog.getByRole('status'))
      .toHaveTextContent('Checking your account has room…')
    await expect.element(button('Upload')).toBeDisabled()
    await expect.element(button('Keep in this browser')).toBeEnabled()

    upload.step = asking('yes')
    await expect.element(button('Upload')).toBeEnabled()
    await expect.element(dialog.getByRole('status')).not.toBeInTheDocument()
  })

  it('offers only Keep when the account has no room, and says why', async () => {
    const upload = await show(asking('checking'))
    upload.step = asking({
      title: 'Your account already holds three saves',
      text: 'Delete one to upload this.',
    })

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Your account already holds three saves Delete one to upload this.')
    expect(buttons()).toEqual(['Keep in this browser'])
  })
})

describe('the upload’s progress', () => {
  it('blocks the app, with no way to close it', async () => {
    const upload = await show(asking())
    await button('Upload').click()
    upload.step = sending

    await expect.element(dialog).toHaveAccessibleName('Uploading “Test Manager (2)”…')
    await expect.element(dialog).toHaveAttribute('aria-modal', 'true')
    // The button that had it is gone.
    await expect.element(dialog).toHaveFocus()
    expect(buttons()).toEqual([])

    await userEvent.keyboard('{Escape}')
    expect(upload.dismiss).not.toHaveBeenCalled()
    await expect.element(dialog).toBeVisible()
  })

  it('says it is still trying', async () => {
    const upload = await show(sending)
    const status = dialog.getByRole('status')
    await expect.element(status).toHaveTextContent('Keep this tab open until it’s done.')

    upload.step = { ...sending, stillTrying: true }
    await expect.element(status).toHaveTextContent('Still trying…')
  })

  it('says it is finishing one from an earlier visit', async () => {
    await show({ ...sending, resuming: true })

    await expect.element(dialog).toHaveAccessibleName('Finishing your upload…')
  })

  it('closes when the upload is done', async () => {
    const upload = await show(sending)
    await expect.element(dialog).toBeVisible()

    Object.assign(upload, { step: { kind: 'idle' }, showing: false })
    await expect.element(dialog).not.toBeInTheDocument()
    expect(upload.dismiss).not.toHaveBeenCalled()
  })
})

describe('a failed upload', () => {
  it('offers another try, and says the save is safe', async () => {
    const upload = await show(sending)
    upload.step = failed()

    await expect.element(dialog).toHaveAccessibleName('Couldn’t reach the server')
    expect(dialog.getByRole('alert').element().textContent?.trim()).toMatch(
      /Your save is still in this browser\.$/,
    )
    expect(buttons()).toEqual(['Close', 'Try again'])

    await button('Try again').click()
    expect(upload.accept).toHaveBeenCalledOnce()
    await button('Close').click()
    expect(upload.dismiss).toHaveBeenCalledOnce()
  })

  it('lists what the account found wrong, with nothing to press but Close', async () => {
    const bundle = newSave()
    const result = validateSave({
      ...bundle,
      players: bundle.players.map((player) => ({ ...player, age: 'old' })),
    })
    const rejections = result.ok ? [] : result.rejections
    expect(rejections).toHaveLength(2)
    await show(
      failed({
        title: 'Your account refused this save',
        text: 'These need fixing first.',
        rejections,
        next: null,
      }),
    )

    await expect.element(dialog.getByText('These need fixing first.')).toBeVisible()
    expect(
      dialog
        .getByRole('listitem')
        .elements()
        .map((item) => item.textContent),
    ).toEqual(rejections.map(formatRejection))
    expect(dialog.getByRole('alert').element().textContent?.trim()).toMatch(
      /Your save is still in this browser\.$/,
    )
    expect(buttons()).toEqual(['Close'])
  })

  it('offers another try after a change in another tab', async () => {
    await show(failed({ title: 'This save changed in another tab', next: 'ask' }))

    await expect.element(button('Try again')).toBeVisible()
  })

  it('offers to sign in again', async () => {
    const upload = await show(failed({ title: 'Sign in again to upload', next: 'sign-in' }))

    await button('Sign in').click()
    expect(upload.accept).toHaveBeenCalledOnce()
  })
})

describe('focus once the dialog closes', () => {
  const close = async (mode: 'local' | 'account') => {
    const main = document.createElement('main')
    main.tabIndex = -1
    const opener = document.createElement('button')
    document.body.append(main, opener)
    onTestFinished(() => {
      main.remove()
      opener.remove()
    })
    opener.focus()
    const save = loaded()
    const upload = await show(sending, save)
    await expect.element(dialog).toHaveFocus()
    save.mode = mode
    upload.showing = false
    await expect.element(dialog).not.toBeInTheDocument()
    return { main, opener }
  }

  it('goes to the page after an upload, as what opened it has gone', async () => {
    const { main } = await close('account')
    await expect.poll(() => document.activeElement).toBe(main)
  })

  it('goes back to what opened it while the save is still here', async () => {
    const { opener } = await close('local')
    await expect.poll(() => document.activeElement).toBe(opener)
  })
})
