// The setup form (ADR 0009 §7) over a stubbed active save: what it asks, its
// defaults, and what it does with the answer.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { goto } from '$app/navigation'
import { downloadFile } from '#lib/save/download.ts'
import { exportSave } from '#lib/save/save-file.ts'
import { takeGridOnArrival } from '#lib/shell/arrival.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { session } from '#lib/auth/session.svelte.ts'
import Page from '../../../src/routes/new/+page.svelte'
import { newSave } from '#specs/fixtures/newSave.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../testing/mock-active-save')).mockActiveSave(importOriginal),
)
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))
vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))

const field = (name: string) => page.getByLabelText(name, { exact: true })
// The date fields are pickers (ADR 0027): open one, then press a day in the
// month it opens on. A day's name is its full date, as in "Tuesday 1 July 2025".
async function pickDate(name: string, date: string) {
  await field(name).click()
  await page.getByRole('button', { name: new RegExp(`(^|\\s)${date}$`) }).click()
}

const game = (label: string) => page.getByRole('radio', { name: label, exact: true })

afterEach(() => {
  activeSave.status = 'booting'
  activeSave.current = null
  activeSave.replaceFailed = null
  vi.restoreAllMocks()
  vi.mocked(goto).mockClear()
  vi.mocked(downloadFile).mockClear()
})

async function fillRequired() {
  await field('Manager name').fill('Pep Ferguson')
  await field('Club name').fill('Leyton Orient')
}

async function startManualSetup() {
  const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
  await render(Page)
  await fillRequired()
  await page.getByRole('radio', { name: 'Build it by hand' }).click()
  return create
}

async function chooseFormation(formation: string) {
  await page.getByRole('combobox', { name: 'Formation' }).click()
  await userEvent.keyboard(`{Control>}a{/Control}${formation}{Enter}`)
}

describe('the setup form', () => {
  it('defaults to a single-club FM26 save in an English 2025/26 season', async () => {
    await render(Page)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Set up your save')
    await expect.element(page.getByRole('radio', { name: 'Single club' })).toBeChecked()
    await expect.element(game('FM26')).toBeChecked()
    await expect.element(field('Season')).toHaveValue('2025/26')
    await expect.element(field('Starts')).toHaveTextContent('1/7/2025')
    await expect.element(field('Ends')).toHaveTextContent('30/6/2026')
    await expect.element(field('Took charge')).toHaveTextContent('1/7/2025')
  })

  it('lays out four sections in one card, over the footer line', async () => {
    await render(Page)

    for (const title of ['You', 'Your club', 'First season', 'Squad']) {
      await expect.element(page.getByRole('region', { name: title })).toBeVisible()
    }
    await expect
      .element(page.getByText('No account needed. Your save stays in this browser.'))
      .toBeVisible()
  })

  it('names the primary action after how the squad will start', async () => {
    await render(Page)

    await expect.element(page.getByRole('button', { name: 'Continue to import' })).toBeVisible()
    await page.getByRole('radio', { name: 'Build it by hand' }).click()
    await expect.element(page.getByRole('button', { name: 'Create save' })).toBeVisible()
    await page.getByRole('radio', { name: 'Import from FM' }).click()
    await expect.element(page.getByRole('button', { name: 'Continue to import' })).toBeVisible()
  })

  it('hints that the tenure follows the season start', async () => {
    await render(Page)

    await expect
      .element(field('Took charge'))
      .toHaveAccessibleDescription(/Took charge follows Starts until you change it\./)
  })

  it('switches between the save types, and offers each game', async () => {
    await render(Page)

    await page.getByRole('radio', { name: 'Journeyman' }).click()
    await page.getByRole('radio', { name: 'Single club' }).click()

    await expect.element(page.getByRole('radio', { name: 'Single club' })).toBeChecked()
    const games = page.getByRole('group', { name: 'Game' }).getByRole('radio')
    expect(games.elements().map((radio) => radio.textContent.trim())).toEqual(['FM26', 'FM27'])
  })

  it('moves the season and the tenure with the game until they are edited', async () => {
    await render(Page)

    await game('FM27').click()
    await expect.element(field('Season')).toHaveValue('2026/27')
    await expect.element(field('Took charge')).toHaveTextContent('1/7/2026')

    await field('Season').fill('26-27')
    await game('FM26').click()
    await expect.element(field('Season')).toHaveValue('26-27')
    await expect.element(field('Starts')).toHaveTextContent('1/7/2026')
  })

  it('keeps the game when the picked one is pressed again', async () => {
    await render(Page)

    await game('FM26').click()

    await expect.element(game('FM26')).toBeChecked()
    await expect.element(field('Season')).toHaveValue('2025/26')
  })

  it('keeps an edited season end when the game changes', async () => {
    await render(Page)

    await pickDate('Ends', '15 June 2026')
    await game('FM27').click()

    await expect.element(field('Ends')).toHaveTextContent('15/6/2026')
  })

  it('moves the tenure with the season start until the tenure is edited', async () => {
    await render(Page)

    await pickDate('Starts', '15 July 2025')
    await expect.element(field('Took charge')).toHaveTextContent('15/7/2025')

    await pickDate('Took charge', '20 July 2025')
    await pickDate('Starts', '10 July 2025')
    await game('FM27').click()
    await expect.element(field('Took charge')).toHaveTextContent('20/7/2025')
  })

  it('says under each field what the checks refuse, focuses the first, and creates nothing', async () => {
    const create = vi.spyOn(activeSave, 'createSave')
    await render(Page)

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect
      .element(field('Manager name'))
      .toHaveAccessibleDescription('A save needs a manager name.')
    await expect.element(field('Manager name')).toHaveFocus()
    // The save name still follows the blank manager name, so only that one is named.
    expect(page.getByText('A save needs a name.').query()).toBeNull()
    await expect.element(field('Club name')).toHaveAttribute('aria-invalid', 'true')
    await expect.element(page.getByText('A save needs a club name.')).toBeVisible()
    // Each error carries the ✕ marker, so colour isn't its only cue.
    await expect
      .element(page.getByRole('alert').filter({ hasText: 'A save needs a club name.' }))
      .toHaveTextContent('✕ A save needs a club name.')
    expect(create).not.toHaveBeenCalled()

    await field('Manager name').fill('Pep Ferguson')
    expect(page.getByText('A save needs a manager name.').query()).toBeNull()
  })

  it('takes the save name from the manager’s until it is edited (ADR 0031 §3)', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    await render(Page)
    await fillRequired()
    await expect.element(field('Save name')).toHaveValue('Pep Ferguson')

    await field('Save name').fill('Road to Europe')
    await field('Manager name').fill('Pep')
    await expect.element(field('Save name')).toHaveValue('Road to Europe')

    await page.getByRole('button', { name: 'Continue to import' }).click()
    await vi.waitFor(() => expect(create).toHaveBeenCalled())
    expect(create.mock.calls[0][0].save).toMatchObject({
      name: 'Road to Europe',
      manager_name: 'Pep',
    })
  })

  it('refuses a save name the user blanked, and focuses it', async () => {
    const create = vi.spyOn(activeSave, 'createSave')
    await render(Page)
    await fillRequired()
    await field('Save name').fill('')

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(field('Save name')).toHaveAccessibleDescription('A save needs a name.')
    await expect.element(field('Save name')).toHaveFocus()
    expect(create).not.toHaveBeenCalled()

    await field('Save name').fill('Road to Europe')
    expect(page.getByText('A save needs a name.').query()).toBeNull()
  })

  it('refuses a season that ends before it starts', async () => {
    await render(Page)
    await fillRequired()
    // The picker opens on June 2026: a year back, to end before 1 July 2025.
    await field('Ends').click()
    for (let month = 0; month < 12; month++) {
      await page.getByRole('button', { name: 'Previous' }).click()
    }
    await page.getByRole('button', { name: /(^|\s)15 June 2025$/ }).click()

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(page.getByText('A season ends after it starts.')).toBeVisible()
  })

  it('creates the save in one go and goes to import by default', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    await render(Page)
    await fillRequired()
    await page.getByRole('radio', { name: 'Journeyman' }).click()

    await userEvent.click(page.getByRole('button', { name: 'Continue to import' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/import'))
    const [bundle] = create.mock.calls[0]
    expect(bundle.save).toMatchObject({ manager_name: 'Pep Ferguson', save_type: 'journeyman' })
    expect(bundle.clubs[0]).toMatchObject({ name: 'Leyton Orient', tenure_start: '2025-07-01' })
    expect(bundle.seasons[0]).toMatchObject({ label: '2025/26' })
    expect(bundle.formations).toEqual([])
  })

  it('asks how the squad will start, importing from FM unless told otherwise', async () => {
    await render(Page)

    await expect
      .element(page.getByRole('group', { name: 'How will you start the squad?' }))
      .toBeVisible()
    await expect.element(page.getByRole('radio', { name: 'Import from FM' })).toBeChecked()
    expect(page.getByRole('combobox', { name: 'Formation' }).query()).toBeNull()
  })

  it('writes the picked preset with the save when built by hand, and lands on the depth chart', async () => {
    const create = await startManualSetup()
    await expect.element(page.getByRole('combobox', { name: 'Formation' })).toHaveValue('4-4-2')
    await chooseFormation('4-2-3-1')

    await userEvent.click(page.getByRole('button', { name: 'Create save' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    const [bundle] = create.mock.calls[0]
    expect(bundle.formations).toMatchObject([{ name: '4-2-3-1' }])
    expect(bundle.clubs[0].active_formation_id).toBe(bundle.formations[0].id)
    expect(takeGridOnArrival()).toBe(false)
  })

  it('opens the grid dialog on the depth chart for a custom shape', async () => {
    const create = await startManualSetup()
    await chooseFormation('Custom')

    await userEvent.click(page.getByRole('button', { name: 'Create save' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(create.mock.calls[0][0].formations).toEqual([])
    expect(takeGridOnArrival()).toBe(true)
  })

  it('lists what the store refuses', async () => {
    vi.spyOn(activeSave, 'createSave').mockResolvedValue({
      ok: false,
      reason: 'invalid',
      rejections: [
        {
          entity: 'save',
          id: null,
          label: null,
          index: null,
          rule: 'shape',
          path: [],
          message: 'The store said no.',
        },
      ],
    })
    await render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(page.getByRole('alert')).toBeVisible()
    expect(page.getByRole('alert').element().textContent).toContain('The store said no.')
    expect(goto).not.toHaveBeenCalled()
  })

  it('says it is creating the save while the store works', async () => {
    vi.spyOn(activeSave, 'createSave').mockReturnValue(new Promise(() => {}))
    await render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
  })

  it('says when the save could not be created', async () => {
    vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: false, reason: 'unavailable' })
    await render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(page.getByText("Your save couldn't be created. Try again.")).toBeVisible()
  })

  it('names the save this browser already holds, and keeps the form', async () => {
    const document = newSave()
    document.save.name = 'Road to Europe'
    activeSave.current = { revision: 0, document }
    activeSave.status = 'ready'
    await render(Page)

    await expect
      .element(page.getByText('This browser already has a save: “Road to Europe”'))
      .toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Export it first' })).toBeVisible()
    await expect.element(page.getByRole('button', { name: 'Continue to import' })).toBeVisible()
  })

  it('starts a new save in place of the held one, once the replace is confirmed', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    const replace = vi.spyOn(activeSave, 'replaceSave').mockResolvedValue({ ok: true })
    const create = vi.spyOn(activeSave, 'createSave')
    await render(Page)

    await fillRequired()
    await page.getByRole('button', { name: 'Continue to import' }).click()
    await expect.element(page.getByRole('heading', { name: 'Replace your save?' })).toBeVisible()
    await page.getByRole('button', { name: 'Replace save' }).click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/import'))
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({ save: expect.objectContaining({ manager_name: 'Pep Ferguson' }) }),
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps the held save when the replace is cancelled', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    const replace = vi.spyOn(activeSave, 'replaceSave')
    await render(Page)

    await fillRequired()
    await page.getByRole('button', { name: 'Continue to import' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
    expect(goto).not.toHaveBeenCalled()
  })

  it.each([
    ['full', 'This browser’s storage is full.'],
    ['unavailable', 'Storing it failed.'],
  ] as const)(
    'says the old save is gone when a replace could not store the new one (%s)',
    async (reason, why) => {
      activeSave.status = 'empty'
      activeSave.replaceFailed = reason
      await render(Page)

      const alert = page.getByRole('alert')
      await expect.element(alert).toBeVisible()
      expect(alert.element().textContent).toContain(
        'Your old save was deleted, but the new one wasn’t stored.',
      )
      expect(alert.element().textContent).toContain(
        `${why} If you were importing a file, the file is unchanged. Import it again, or set up a save below.`,
      )
    },
  )

  it('says nothing of a replace when none failed', async () => {
    await render(Page)

    await expect.element(field('Manager name')).toBeVisible()
    expect(page.getByRole('alert').query()).toBeNull()
  })

  it('asks for a season name', async () => {
    await render(Page)
    await fillRequired()
    await field('Season').fill('')

    await page.getByRole('button', { name: 'Continue to import' }).click()

    await expect.element(field('Season')).toHaveAccessibleDescription('A season needs a name.')
    await expect.element(field('Season')).toHaveFocus()
  })

  it('exports the held save from the notice', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    await render(Page)

    await page.getByRole('button', { name: 'Export it first' }).click()

    expect(downloadFile).toHaveBeenCalledOnce()
  })

  it('closes the confirm and explains when the replace lost the old save', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    vi.spyOn(activeSave, 'replaceSave').mockImplementation(() => {
      activeSave.current = null
      activeSave.status = 'empty'
      activeSave.replaceFailed = 'full'
      return Promise.resolve({ ok: false, reason: 'unavailable' })
    })
    await render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Continue to import' }).click()
    await page.getByRole('button', { name: 'Replace save' }).click()

    await expect
      .element(page.getByText('Your old save was deleted, but the new one wasn’t stored.'))
      .toBeVisible()
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(page.getByText("Your save couldn't be created. Try again.").query()).toBeNull()
  })

  it('says why a restored file was refused, and that nothing changed', async () => {
    const { container } = await render(Page)

    const input = page.elementLocator(container.querySelector('input[type="file"]')!)
    await userEvent.upload(input, new File(['not json'], 'save.json'))

    await expect.element(page.getByText('This file can’t be restored')).toBeVisible()
    await expect.element(page.getByText(/Nothing changed\.$/)).toBeVisible()
  })

  it('offers to restore a save file instead of setting one up', async () => {
    await render(Page)

    await expect.element(page.getByRole('button', { name: 'Restore from a file…' })).toBeVisible()
  })
})

describe('the header', () => {
  afterEach(() => {
    session.status = { kind: 'signed-out' }
  })

  it('signs in from its account button, back to the home page', async () => {
    session.status = { kind: 'signed-out' }
    const signIn = vi.spyOn(session, 'signIn').mockResolvedValue()
    await render(Page)
    await page.getByRole('banner').getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('button', { name: 'I have an account' }).click()

    expect(signIn).toHaveBeenCalledExactlyOnceWith('/')
  })
})

describe('the way in for an account user', () => {
  const offer = () => page.getByRole('button', { name: 'Sign in to open a save from your account' })

  afterEach(() => {
    session.status = { kind: 'signed-out' }
  })

  it('signs in and opens the depth chart, when there is no save here', async () => {
    const signIn = vi.spyOn(session, 'signIn').mockResolvedValue()
    activeSave.status = 'empty'
    await render(Page)
    await offer().click()

    expect(signIn).toHaveBeenCalledExactlyOnceWith('/')
  })

  const reopen = () => page.getByRole('button', { name: 'Open a save from your account' })

  it.each(['ready', 'checking'] as const)(
    'signed in but on this browser alone, asks the account again (%s)',
    async (after) => {
      const retry = vi.spyOn(activeSave, 'retryAccount').mockImplementation(async () => {
        activeSave.status = after
      })
      activeSave.status = 'empty'
      session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
      await render(Page)
      expect(offer().query()).toBeNull()
      await reopen().click()

      expect(retry).toHaveBeenCalledOnce()
      expect(vi.mocked(goto).mock.calls).toEqual(after === 'ready' ? [['/']] : [])
    },
  )

  it('says why the account couldn’t be opened', async () => {
    activeSave.status = 'empty'
    activeSave.refusal = {
      title: 'We can’t open any more new accounts today',
      text: 'You can still plan in this browser. Try again later.',
    }
    session.status = { kind: 'signed-in', userId: 'kp_sam', email: null }
    await render(Page)

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('You can still plan in this browser.')
    activeSave.refusal = null
  })

  it('is not offered beside a save, or where there are no accounts', async () => {
    await render(Page)
    expect(offer().query()).toBeNull()

    activeSave.status = 'empty'
    session.status = { kind: 'unavailable' }
    await expect.element(page.getByRole('heading', { name: 'Set up your save' })).toBeVisible()
    expect(offer().query()).toBeNull()
  })
})

describe('setup in an account', () => {
  beforeEach(() => {
    activeSave.mode = 'account'
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
  })

  afterEach(() => {
    activeSave.mode = null
  })

  it('adds a save beside the open one, asking nothing', async () => {
    const create = await startManualSetup()
    await chooseFormation('4-3-3')
    await expect.element(page.getByText('This save is kept in your account.')).toBeVisible()
    await page.getByRole('button', { name: 'Create save' }).click()

    await vi.waitFor(() => expect(create).toHaveBeenCalledOnce())
    expect(page.getByRole('alertdialog').query()).toBeNull()
  })

  it.each([
    [
      { ok: false, reason: 'unsaved' },
      'Changes to “Test Manager” haven’t been saved yet. Go back and retry them first.',
    ],
    [
      {
        ok: false,
        reason: 'full',
        refusal: { title: 'Your account is full', text: 'Delete one.' },
      },
      'Your account is full. Delete one.',
    ],
  ] as const)('says why a save was refused (%o)', async (result, text) => {
    const create = await startManualSetup()
    create.mockResolvedValue(result)
    await chooseFormation('4-3-3')
    await page.getByRole('button', { name: 'Create save' }).click()

    await expect.element(page.getByText(text)).toBeVisible()
  })

  it('sends the same save when nothing changed since the last try, and a new one when something did', async () => {
    const create = await startManualSetup()
    create.mockResolvedValue({ ok: false, reason: 'unavailable' })
    await chooseFormation('4-3-3')
    const submit = page.getByRole('button', { name: 'Create save' })
    const sent = (index: number) => create.mock.calls[index][0].save

    await submit.click()
    await expect.element(submit).toBeEnabled()
    await submit.click()
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    expect(sent(1).id).toBe(sent(0).id)

    await field('Manager name').fill('Sam Okafor')
    await submit.click()
    await vi.waitFor(() => expect(create).toHaveBeenCalledTimes(3))
    expect(sent(2)).toMatchObject({ manager_name: 'Sam Okafor' })
    expect(sent(2).id).not.toBe(sent(0).id)
  })

  it('says why a restored file was refused', async () => {
    vi.spyOn(activeSave, 'importSave').mockResolvedValue({
      ok: false,
      reason: 'full',
      refusal: { title: 'Your account is full', text: 'Delete one.' },
    })
    activeSave.current = null
    activeSave.status = 'empty'
    await render(Page)
    await userEvent.upload(
      page.elementLocator(document.querySelector('input[type=file]')!),
      new File([exportSave(newSave(), new Date()).contents], 'a.fmsp.json'),
    )

    await expect.element(page.getByText(/^Your account is full. Delete one./)).toBeVisible()
  })
})
