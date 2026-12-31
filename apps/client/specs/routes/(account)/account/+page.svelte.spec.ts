// `/account` (ADR 0026) inside both its layouts, over a scripted account and
// browser store. The layouts matter: the session goes with the account, and the
// account layout would then leave for sign-in.
import { StorageError, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { createRawSnippet, mount, unmount, type Component } from 'svelte'
import { page, userEvent } from 'vite-plus/test/browser'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  onTestFinished,
  type Mock,
} from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { accountDeletion } from '#lib/account/account-deletion.svelte.ts'
import { session } from '#lib/auth/session.svelte.ts'
import { SessionError } from '#lib/auth/token-source.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { downloadFile } from '#lib/save/download.ts'
import { signOut } from '#lib/shell/sign-out.svelte.ts'
import { openLocalStore, type PendingWrites } from '#lib/storage/local.ts'
import { gone, named } from '#specs/lib/save/testing/holds.ts'
import { row } from '#specs/lib/save/testing/rows.ts'
import RootLayout from '../../../../src/routes/+layout.svelte'
import AccountLayout from '../../../../src/routes/(account)/+layout.svelte'
import Page from '../../../../src/routes/(account)/account/+page.svelte'
import { bootWith, stores } from '../../testing/mock-account-save'

const { goto } = vi.hoisted(() => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('$app/navigation', () => ({ goto }))
vi.mock('$app/state', () => ({
  page: { url: new URL('http://localhost/account'), route: { id: '/(account)/account' } },
}))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../testing/mock-account-save')).mockAccountSave(importOriginal),
)
vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))

const EMAIL = 'sam@example.com'
const offline = () => new StorageError('unavailable', 'offline')
const button = (name: string) => page.getByRole('button', { name, exact: true })
const dialog = () => page.getByRole('alertdialog')
const confirmBox = () => dialog().getByRole('textbox')
const heading = (name: string) => page.getByRole('heading', { level: 1, name, exact: true })
const files = () => vi.mocked(downloadFile).mock.calls.map(([file]) => file.name)

const asSnippet = (component: Component<never>, props: object = {}) =>
  createRawSnippet(() => ({
    render: () => '<div></div>',
    setup: (target) => {
      const mounted = mount(component as Component, { target, props })
      return () => void unmount(mounted)
    },
  }))

const show = async (account: SaveBundle[] = [], browser: SaveBundle[] = []) => {
  await bootWith(activeSave, account, browser)
  const children = asSnippet(AccountLayout as Component<never>, {
    children: asSnippet(Page as Component<never>),
    params: {},
    data: {},
  })
  await render(RootLayout, { children, params: {}, data: {} })
}

/** What `session.fetch` does with the API's `401`: its own spec holds it to this. */
const unauthenticated = (): Promise<never> => {
  if (session.ongone) {
    session.ongone()
  } else {
    session.expired = true
  }
  return Promise.reject(new SessionError('unauthenticated'))
}

/** What the API says to each call in turn, the last one from then on. */
const answers = (...statuses: (number | Error)[]) => {
  const send = vi.mocked(session.fetch)
  send.mockReset()
  statuses.forEach((status, index) => {
    const reply: typeof session.fetch = async (_path, _init, options) => {
      if (status instanceof Error) {
        throw status
      }
      options?.onsend?.()
      if (status === 401) {
        return unauthenticated()
      }
      return new Response(null, { status })
    }
    if (index === statuses.length - 1) {
      send.mockImplementation(reply)
    } else {
      send.mockImplementationOnce(reply)
    }
  })
  return send
}

const openDelete = async (account: SaveBundle[] = [], browser: SaveBundle[] = []) => {
  await show(account, browser)
  if (browser.length > 0) {
    // The upload offer comes first.
    await button('Keep in this browser').click()
  }
  await button('Delete account…').click()
  await expect.element(confirmBox()).toBeVisible()
}
const typeEmail = () => confirmBox().fill(` ${EMAIL.toUpperCase()} `)
const inDialog = (name: string) => dialog().getByRole('button', { name, exact: true })

/** Leave the open save with a change the account won't store. */
const holdAChange = async (save: SaveBundle) => {
  vi.mocked(stores.account.applyBatch).mockRejectedValue(offline())
  activeSave.edit([{ op: 'update', entity: 'save', row: { ...save.save, name: 'Renamed' } }])
  await vi.waitFor(() => expect(activeSave.saving).toBe('held'))
}

/** The session turns out to have ended when `call` is next made. */
const endsSession = (call: Mock<(...args: never[]) => Promise<never>>) =>
  call.mockImplementation(unauthenticated)

beforeEach(() => {
  session.status = { kind: 'signed-in', userId: 'kp_sam', email: EMAIL }
  vi.spyOn(session, 'start').mockResolvedValue(null)
  vi.spyOn(session, 'fetch')
  answers(204)
  vi.spyOn(session, 'signIn').mockResolvedValue()
  vi.spyOn(session, 'signInForNewPassword').mockResolvedValue()
  vi.spyOn(session, 'signOut').mockResolvedValue()
  vi.spyOn(activeSave, 'continueWithoutAccount').mockResolvedValue()
})

afterEach(async () => {
  // A session that ended with a change held has kept it in this browser.
  await activeSave.kept.forgetUser('kp_sam')
  activeSave.kept.deleted = []
  accountDeletion.deleted = null
  accountDeletion.showing = false
  session.ongone = null
  session.status = { kind: 'signed-out' }
  session.expired = false
  session.signOutFailed = false
  session.passwordChanged = false
  session.signInFailed = false
  vi.restoreAllMocks()
  goto.mockClear()
  vi.mocked(downloadFile).mockReset()
  vi.mocked(stores.account.applyBatch).mockReset()
})

describe('the account screen', () => {
  it('says who is signed in, under the minimal header when no save is open', async () => {
    await show()

    await expect.element(page.getByText(EMAIL)).toBeVisible()
    await expect.element(page.getByText('Your email can’t be changed.')).toBeVisible()
    await expect
      .element(button('Delete account…'))
      .toHaveAccessibleDescription('Deletes your account and every save in it.')
    const banner = page.getByRole('banner')
    await expect.element(banner).toMatchTextContent('FM Squad Planner')
    await expect.element(banner.getByRole('link', { name: `Account: ${EMAIL}` })).toBeVisible()
    expect(banner.getByRole('navigation').query()).toBeNull()
  })

  it('says only that they are signed in without an email', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
    await show()

    await expect.element(page.getByText('Signed in', { exact: true })).toBeVisible()
    expect(page.getByText('Your email can’t be changed.').query()).toBeNull()
  })

  it('goes straight to sign-in and back, signed out', async () => {
    session.status = { kind: 'signed-out' }
    await show()

    await vi.waitFor(() => expect(session.signIn).toHaveBeenCalledExactlyOnceWith('/account'))
    expect(goto).toHaveBeenCalledExactlyOnceWith('/', { replaceState: true })
    expect(button('Delete account…').query()).toBeNull()
  })

  it('shows a blank panel while the session is restored', async () => {
    session.status = { kind: 'restoring' }
    await show()

    await expect.element(page.getByRole('banner')).toBeVisible()
    expect(document.querySelector('[aria-hidden="true"].max-w-md')).not.toBeNull()
    expect(page.getByText(/sign/i).query()).toBeNull()
    expect(session.signIn).not.toHaveBeenCalled()
  })

  it('signs out as the menu does', async () => {
    const start = vi.spyOn(signOut, 'start').mockResolvedValue()
    await show()
    await button('Sign out').click()

    expect(start).toHaveBeenCalledExactlyOnceWith(activeSave)
  })

  it('says a password changed, once', async () => {
    session.passwordChanged = true
    await show()
    await expect.element(page.getByText('Password changed.')).toBeVisible()

    session.status = { kind: 'restoring' }
    await vi.waitFor(() => expect(page.getByText(EMAIL).query()).toBeNull())
    expect(session.passwordChanged).toBe(false)
  })

  it('names the account when the session has ended', async () => {
    await show()
    session.expired = true
    session.status = { kind: 'signed-out' }

    await expect.element(page.getByText('Sign in again to see your account.')).toBeVisible()
  })

  it('still names whose it was behind the ended session, with a save open', async () => {
    await show([named('First career')])
    await expect.element(page.getByText(EMAIL)).toBeVisible()
    session.expired = true
    session.status = { kind: 'signed-out' }

    await expect.element(page.getByText('You’ve been signed out')).toBeVisible()
    await expect.element(page.getByText(EMAIL)).toBeInTheDocument()
  })
})

describe('Change password', () => {
  const open = async (account: SaveBundle[] = []) => {
    await show(account)
    await button('Change password…').click()
    await expect.element(dialog()).toBeVisible()
  }

  it('says what will happen before it calls anything, then leaves for Kinde', async () => {
    await open()
    await expect.element(dialog()).toMatchTextContent('Change your password?')
    await expect.element(dialog()).toMatchTextContent('Enter the code we email you there')
    await expect.element(dialog()).toMatchTextContent('If you stop partway')
    expect(
      dialog()
        .getByText(/been saved/)
        .query(),
    ).toBeNull()
    expect(session.fetch).not.toHaveBeenCalled()

    await inDialog('Continue').click()
    await vi.waitFor(() =>
      expect(session.signInForNewPassword).toHaveBeenCalledExactlyOnceWith('/account'),
    )
    // The page is about to go.
    await expect.element(inDialog('Opening…')).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).toBeVisible()
  })

  it('stays open when it couldn’t start, and tries again', async () => {
    answers(503, 204)
    await open()
    await inDialog('Continue').click()
    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('Couldn’t start the change')
    expect(session.signInForNewPassword).not.toHaveBeenCalled()

    await inDialog('Continue').click()
    await vi.waitFor(() => expect(session.signInForNewPassword).toHaveBeenCalledOnce())
  })

  it('holds Continue after too many, until it is opened again', async () => {
    vi.mocked(session.fetch).mockResolvedValue(
      Response.json(
        { error: { kind: 'rate_limited', reason: 'password_change', message: 'slow down' } },
        { status: 429 },
      ),
    )
    await open()
    await inDialog('Continue').click()
    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('You’ve started too many password changes')
    await expect.element(inDialog('Continue')).toBeDisabled()

    await inDialog('Cancel').click()
    await button('Change password…').click()
    await expect.element(inDialog('Continue')).toBeEnabled()
  })

  it('says unsent changes will be lost', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    await button('Change password…').click()

    await expect.element(dialog().getByText('1 change hasn’t been saved')).toBeVisible()
    await expect.element(dialog().getByText('It’ll be lost if you continue.')).toBeVisible()
  })

  it('counts more than one', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    activeSave.edit([{ op: 'update', entity: 'club', row: { ...save.clubs[0], name: 'Again' } }])
    await button('Change password…').click()

    await expect.element(dialog().getByText('2 changes haven’t been saved')).toBeVisible()
    await expect.element(dialog().getByText('They’ll be lost if you continue.')).toBeVisible()
  })

  it('stays open, still signed in, when the sign-in page can’t be reached', async () => {
    vi.mocked(session.signInForNewPassword).mockImplementationOnce(async () => {
      session.signInFailed = true
    })
    await open()
    await inDialog('Continue').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('Couldn’t start the change')
    await expect.element(inDialog('Continue')).toBeEnabled()
    // The dialog says it, so the toast doesn't.
    expect(session.signInFailed).toBe(false)
  })

  it('gives way to an ended session, and doesn’t come back after it', async () => {
    endsSession(vi.mocked(session.fetch))
    await open()
    await inDialog('Continue').click()
    await vi.waitFor(() => expect(session.expired).toBe(true))
    session.expired = false

    await expect.element(button('Change password…')).toBeVisible()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(session.signInForNewPassword).not.toHaveBeenCalled()
  })

  it('gives way to the out-of-date message', async () => {
    onTestFinished(() => void (activeSave.status = 'empty'))
    const reload = page.getByRole('link', { name: 'Reload' })
    vi.mocked(session.fetch).mockResolvedValue(new Response(null, { status: 426 }))
    await show([named('First career')])
    await button('Change password…').click()
    await inDialog('Continue').click()

    await expect.element(page.getByText('A newer version is open')).toBeVisible()
    // Nothing covers it.
    await reload.click({ trial: true })
  })

  it('is closed when Back restores the page it left', async () => {
    await open()
    await inDialog('Continue').click()
    await expect.element(inDialog('Opening…')).toBeDisabled()

    // A page loading for the first time says so too.
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false }))
    await expect.element(inDialog('Opening…')).toBeVisible()
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
  })
})

describe('Delete account', () => {
  it('deletes nothing on Cancel, and forgets what was typed', async () => {
    await openDelete()
    await typeEmail()
    await inDialog('Cancel').click()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())
    expect(session.fetch).not.toHaveBeenCalled()

    await button('Delete account…').click()
    await expect.element(confirmBox()).toHaveValue('')
  })

  it('deletes nothing until the email is typed, even if asked to', async () => {
    await openDelete()
    await accountDeletion.confirm()

    expect(session.fetch).not.toHaveBeenCalled()
    expect(accountDeletion.deleted).toBeNull()
  })
  it('downloads each save, stops, and deletes on a second click', async () => {
    await openDelete([named('First career'), named('Road to Europe')])
    await expect
      .element(dialog())
      .toMatchTextContent(`${EMAIL} and its 2 saves will be deleted for good.`)
    await expect
      .element(dialog().getByRole('checkbox', { name: /each save first \(2 files\)/ }))
      .toBeChecked()
    await expect.element(inDialog('Download copies')).toBeDisabled()

    await typeEmail()
    await inDialog('Download copies').click()
    await expect.element(dialog().getByText('Check your downloads folder')).toBeVisible()
    expect(files()).toEqual([
      expect.stringMatching(/^First career — .*\.fmsp\.json$/),
      expect.stringMatching(/^Road to Europe — .*\.fmsp\.json$/),
    ])
    await expect.element(dialog()).toMatchTextContent(files()[1])
    expect(session.fetch).not.toHaveBeenCalled()

    await inDialog('Delete account').click()
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    await expect.element(page.getByText(files()[0])).toBeVisible()
    expect(session.status.kind).toBe('signed-out')
    expect(activeSave.continueWithoutAccount).toHaveBeenCalledOnce()
    // The account layout never saw the session go.
    expect(session.signIn).not.toHaveBeenCalled()
    expect(session.signOut).not.toHaveBeenCalled()

    await button('Continue without an account').click()
    expect(session.signOut).toHaveBeenCalledOnce()
  })

  it('downloads them all again when asked', async () => {
    await openDelete([named('First career')])
    await expect.element(dialog()).toMatchTextContent('and its save will be deleted')
    await typeEmail()
    await inDialog('Download copies').click()
    await inDialog('Download again').click()

    await vi.waitFor(() => expect(files()).toHaveLength(2))
    await expect.element(inDialog('Delete account')).toBeEnabled()
  })

  it('deletes on one click with nothing to download', async () => {
    await openDelete()
    await expect.element(dialog()).toMatchTextContent(`${EMAIL} will be deleted for good.`)
    expect(dialog().getByRole('checkbox').query()).toBeNull()
    await typeEmail()
    await inDialog('Delete account').click()

    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    expect(page.getByText(/You downloaded/).query()).toBeNull()
  })

  it('deletes on one click without copies, leaving unsent changes unsent', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    const drain = vi.spyOn(activeSave, 'drain')
    await button('Delete account…').click()
    await dialog().getByRole('checkbox').click()
    await typeEmail()
    await inDialog('Delete account').click()

    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    expect(downloadFile).not.toHaveBeenCalled()
    expect(drain).not.toHaveBeenCalled()
  })

  it('asks for the fixed words without an email', async () => {
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
    await openDelete()
    await expect.element(dialog()).toMatchTextContent('Your account will be deleted for good.')
    await confirmBox().fill('sam@example.com')
    await expect.element(inDialog('Delete account')).toBeDisabled()
    await confirmBox().fill('delete-account')
    await expect.element(inDialog('Delete account')).toBeEnabled()
  })

  it('downloads and deletes nothing while changes can’t be stored', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    await button('Delete account…').click()
    await typeEmail()
    await inDialog('Download copies').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('1 change hasn’t been saved, so your download would be missing it.')
    expect(downloadFile).not.toHaveBeenCalled()
    expect(session.fetch).not.toHaveBeenCalled()
  })

  it('counts every change that can’t be stored', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    activeSave.edit([{ op: 'update', entity: 'club', row: { ...save.clubs[0], name: 'Again' } }])
    await button('Delete account…').click()
    await typeEmail()
    await inDialog('Download copies').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent('2 changes haven’t been saved, so your download would be missing them.')
    expect(downloadFile).not.toHaveBeenCalled()
  })

  it('downloads nothing when the account refuses the change it was waiting on', async () => {
    const save = named('First career')
    await show([save])
    await holdAChange(save)
    vi.mocked(stores.account.applyBatch).mockImplementation(async (_id, { batch_id }) => ({
      outcome: 'conflict',
      batch_id,
      revision: 8,
      rows: [],
    }))
    await button('Delete account…').click()
    await typeEmail()
    await inDialog('Download copies').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent(
        'Some changes haven’t been saved, so your download would be missing them.',
      )
    expect(downloadFile).not.toHaveBeenCalled()
    expect(session.fetch).not.toHaveBeenCalled()
  })

  describe('when the session ends meanwhile', () => {
    /** It gives way to *You've been signed out*, and isn't there after it. */
    const expectClosed = async () => {
      await vi.waitFor(() => expect(session.expired).toBe(true))
      await vi.waitFor(() => expect(accountDeletion.showing).toBe(false))
      expect(accountDeletion.step).toBeNull()
      expect(accountDeletion.problem).toBeNull()
      expect(accountDeletion.deleted).toBeNull()
      session.expired = false
      await vi.waitFor(() => expect(dialog().query()).toBeNull())
    }

    it('closes while it stores changes', async () => {
      const save = named('First career')
      await show([save])
      await holdAChange(save)
      await button('Delete account…').click()
      await typeEmail()
      endsSession(vi.mocked(stores.account.applyBatch))
      await inDialog('Download copies').click()

      await expectClosed()
      expect(downloadFile).not.toHaveBeenCalled()
      expect(session.fetch).not.toHaveBeenCalled()
    })

    it('closes while it downloads', async () => {
      await openDelete([named('First career'), named('Road to Europe')])
      await typeEmail()
      endsSession(vi.mocked(stores.account.loadSave))
      await inDialog('Download copies').click()

      await expectClosed()
      expect(session.fetch).not.toHaveBeenCalled()
    })

    it('closes when the delete is refused for it', async () => {
      endsSession(vi.mocked(session.fetch))
      await openDelete()
      await typeEmail()
      await inDialog('Delete account').click()

      await expectClosed()
    })
  })

  it('stops at a download that fails, and goes on from it', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    await openDelete([first, second])
    const load = vi.mocked(stores.account.loadSave)
    const real = load.getMockImplementation()!
    load.mockImplementation((id) => (id === second.save.id ? Promise.reject(offline()) : real(id)))
    await typeEmail()
    await inDialog('Download copies').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toMatchTextContent(/Couldn’t download Road to Europe, .*Nothing was deleted\./)
    await expect.element(dialog().getByText('Sent to browser')).toBeVisible()
    await expect.element(dialog().getByText('Not downloaded')).toBeVisible()
    expect(session.fetch).not.toHaveBeenCalled()

    load.mockImplementation(real)
    await inDialog('Download copies').click()
    await expect.element(dialog().getByText('Check your downloads folder')).toBeVisible()
    expect(files()).toHaveLength(2)
  })

  it('needs no copy of a save deleted elsewhere meanwhile', async () => {
    const [first, second] = [named('First career'), named('Road to Europe')]
    await openDelete([first, second])
    const load = vi.mocked(stores.account.loadSave)
    const real = load.getMockImplementation()!
    load.mockImplementation((id) => (id === second.save.id ? Promise.reject(gone()) : real(id)))
    await typeEmail()
    await inDialog('Download copies').click()

    await expect.element(inDialog('Delete account')).toBeEnabled()
    await expect.element(dialog()).toMatchTextContent('and its save will be deleted')
  })

  it('is blocked until the saves load', async () => {
    await show([named('First career')])
    const list = vi.mocked(stores.account.listSaves)
    const real = list.getMockImplementation()!
    let fail: (error: Error) => void = () => {}
    list.mockImplementation(() => new Promise((_, reject) => (fail = reject)))
    await button('Delete account…').click()
    await expect.element(dialog().getByText('Loading your saves…')).toBeVisible()
    await typeEmail()
    await expect.element(inDialog('Download copies')).toBeDisabled()

    fail(offline())
    await expect.element(dialog().getByText('Couldn’t load your saves')).toBeVisible()
    expect(inDialog('Download copies').query()).toBeNull()

    list.mockImplementation(real)
    await inDialog('Retry').click()
    await expect.element(inDialog('Download copies')).toBeEnabled()
  })

  it('can’t be dismissed while it deletes', async () => {
    let answer: (response: Response) => void = () => {}
    vi.mocked(session.fetch).mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    await openDelete()
    await typeEmail()
    await inDialog('Delete account').click()

    await expect.element(inDialog('Deleting…')).toBeDisabled()
    await expect.element(inDialog('Cancel')).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    accountDeletion.close()
    await expect.element(dialog()).toBeVisible()

    answer(new Response(null, { status: 204 }))
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
  })

  it('takes a 401 as having landed only once an answer was unclear', async () => {
    answers(503, 401)
    await openDelete()
    await typeEmail()
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')

    await inDialog('Delete account').click()
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    expect(session.expired).toBe(false)
  })

  it('says it is gone when another call finds out, reopened after Cancel', async () => {
    answers(503)
    await openDelete([], [named('Only here')])
    await typeEmail()
    await dialog()
      .getByRole('checkbox', { name: /only in this browser/ })
      .click()
    await inDialog('Download copies').click()
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')
    await inDialog('Cancel').click()
    await vi.waitFor(() => expect(dialog().query()).toBeNull())

    vi.mocked(stores.account.listSaves).mockImplementation(unauthenticated)
    await button('Delete account…').click()
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    // Reopening unticked it, so it stays.
    await expect.element(page.getByText('The save in this browser is still here.')).toBeVisible()
    expect(stores.local.deleteSave).not.toHaveBeenCalled()
    expect(session.expired).toBe(false)
  })

  it('says so when coming back to the window finds out', async () => {
    answers(503)
    await openDelete([named('First career')])
    await dialog().getByRole('checkbox').click()
    await typeEmail()
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')

    vi.mocked(stores.account.isCurrent).mockImplementation(unauthenticated)
    await activeSave.checkCurrent()
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    expect(session.expired).toBe(false)
  })

  it('leaves a save in this browser that was ticked only after the delete', async () => {
    answers(503)
    await openDelete([named('First career')], [named('Only here')])
    const copies = dialog().getByRole('checkbox', { name: /Download a copy/ })
    await copies.click()
    await typeEmail()
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')
    await dialog()
      .getByRole('checkbox', { name: /only in this browser/ })
      .click()
    await copies.click()

    vi.mocked(stores.account.loadSave).mockImplementation(unauthenticated)
    await inDialog('Download copies').click()
    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    await expect.element(page.getByText('The save in this browser is still here.')).toBeVisible()
    expect(stores.local.deleteSave).not.toHaveBeenCalled()
  })

  it('doesn’t take one so when the API was never asked, or said no', async () => {
    answers(new SessionError('unreachable'), 422, 401)
    await openDelete()
    await typeEmail()
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')
    await inDialog('Delete account').click()
    await expect.element(dialog().getByRole('alert')).toMatchTextContent('Not deleted')
    await inDialog('Delete account').click()

    await vi.waitFor(() => expect(session.expired).toBe(true))
    expect(accountDeletion.deleted).toBeNull()
  })

  it('removes the user’s unsent changes from this browser, and nobody else’s', async () => {
    const local = await openLocalStore()
    const save = named('Road to Europe')
    const stash = (user_id: string): PendingWrites => ({
      id: crypto.randomUUID(),
      user_id,
      save_id: save.save.id,
      save_name: save.save.name,
      in_flight: null,
      waiting: [],
      queued: [],
    })
    const [mine, theirs] = [stash('kp_sam'), stash('kp_alex')]
    onTestFinished(async () => {
      await local.dropPendingWrites([mine.id, theirs.id])
      local.close()
    })
    await local.keepPendingWrites(mine)
    await local.keepPendingWrites(theirs)
    await openDelete([save])
    await dialog()
      .getByRole('checkbox', { name: /of (your|each) save first/ })
      .click()
    await typeEmail()
    expect(await local.pendingWrites()).toHaveLength(2)
    await inDialog('Delete account').click()

    await expect.element(heading('Your account and its data have been deleted')).toBeVisible()
    await vi.waitFor(async () => expect(await local.pendingWrites()).toEqual([theirs]))
  })

  describe('with a save only in this browser', () => {
    const also = () => dialog().getByRole('checkbox', { name: /only in this browser/ })

    it('keeps it unless asked, and goes back to it', async () => {
      await openDelete([named('First career')], [named('Only here')])
      await expect.element(also()).not.toBeChecked()
      await expect.element(dialog()).toMatchTextContent('and its save will be deleted')
      await typeEmail()
      await inDialog('Download copies').click()
      await inDialog('Delete account').click()

      await expect.element(page.getByText('The save in this browser is still here.')).toBeVisible()
      expect(files()).toHaveLength(1)
      expect(stores.local.deleteSave).not.toHaveBeenCalled()
      await button('Back to your save').click()
      expect(session.signOut).toHaveBeenCalledOnce()
    })

    it('names no club or season when it has neither', async () => {
      await show([], [named('Only here')])
      vi.mocked(stores.local.listSaves).mockResolvedValue([
        row({ club_name: null, season_label: null }),
      ])
      await button('Keep in this browser').click()
      await button('Delete account…').click()

      await expect.element(also()).toHaveAccessibleDescription('It isn’t in your account.')
    })

    it('downloads it too, and deletes it only after the account', async () => {
      answers(503, 204)
      await openDelete([named('First career')], [named('Only here')])
      await also().click()
      await expect.element(dialog().getByText(/each save first \(2 files\)/)).toBeVisible()
      await typeEmail()
      await inDialog('Download copies').click()
      await inDialog('Delete account').click()
      await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')
      expect(stores.local.deleteSave).not.toHaveBeenCalled()

      await inDialog('Delete account').click()
      await expect
        .element(heading('Your account, its data and the save in this browser have been deleted'))
        .toBeVisible()
      expect(files()[1]).toMatch(/^Only here — /)
      expect(stores.local.deleteSave).toHaveBeenCalledOnce()
      await expect.element(button('Continue without an account')).toBeVisible()
    })

    it('deletes it when it was ticked for the try that found the account gone', async () => {
      answers(503, 401)
      await openDelete([], [named('Only here')])
      await typeEmail()
      await inDialog('Delete account').click()
      await expect.element(dialog().getByRole('alert')).toMatchTextContent('Couldn’t confirm')
      await also().click()
      await dialog()
        .getByRole('checkbox', { name: /of your save first/ })
        .click()
      await inDialog('Delete account').click()

      await expect
        .element(heading('Your account, its data and the save in this browser have been deleted'))
        .toBeVisible()
      expect(stores.local.deleteSave).toHaveBeenCalledOnce()
    })

    it('says when it couldn’t be deleted, and tries that alone again', async () => {
      await openDelete([], [named('Only here')])
      const send = answers(204)
      const remove = vi.mocked(stores.local.deleteSave)
      const real = remove.getMockImplementation()!
      remove.mockRejectedValue(offline())
      await also().click()
      await dialog()
        .getByRole('checkbox', { name: /of your save first/ })
        .click()
      await typeEmail()
      await inDialog('Delete account').click()

      await expect.element(page.getByText('Couldn’t delete the save in this browser')).toBeVisible()
      await expect.element(button('Back to your save')).toBeVisible()
      remove.mockImplementation(real)
      await button('Try again').click()

      await expect
        .element(heading('Your account, its data and the save in this browser have been deleted'))
        .toBeVisible()
      expect(send).toHaveBeenCalledOnce()
    })
  })
})

describe('leaving the final screen', () => {
  it('stays, and says so, when Kinde’s logout can’t start', async () => {
    vi.mocked(session.signOut).mockImplementationOnce(async () => {
      session.signOutFailed = true
    })
    await openDelete()
    await typeEmail()
    await inDialog('Delete account').click()
    await button('Continue without an account').click()

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('Couldn’t finish signing you out')
    expect(page.getByText(/You’re signed out here/).query()).toBeNull()

    await button('Continue without an account').click()
    expect(session.signOut).toHaveBeenCalledTimes(2)
  })

  it('can be left again when Back restores it', async () => {
    await openDelete()
    await typeEmail()
    await inDialog('Delete account').click()
    await button('Continue without an account').click()
    await expect.element(button('Continue without an account')).toBeDisabled()

    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    await expect.element(button('Continue without an account')).toBeEnabled()
  })
})
