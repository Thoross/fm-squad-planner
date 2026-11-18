// The setup form (ADR 0009 §7) over a stubbed active save: what it asks, its
// defaults, and what it does with the answer.
import { page, userEvent } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import { goto } from '$app/navigation'
import { takeGridOnArrival } from '#lib/shell/arrival.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../src/routes/new/+page.svelte'
import { newSave } from '../../lib/storage/testing/fixtures'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../testing/mock-active-save')).mockActiveSave(importOriginal),
)
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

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
})

async function fillRequired() {
  await field('Manager name').fill('Pep Ferguson')
  await field('Club name').fill('Leyton Orient')
}

describe('the setup form', () => {
  it('defaults to a single-club FM26 save in an English 2025/26 season', async () => {
    render(Page)

    await expect
      .element(page.getByRole('heading', { level: 1 }))
      .toHaveTextContent('Set up your save')
    await expect.element(page.getByRole('radio', { name: 'Single club' })).toBeChecked()
    await expect.element(game('FM26')).toBeChecked()
    await expect.element(field('Season')).toHaveValue('2025/26')
    await expect.element(field('Starts')).toHaveTextContent('1 Jul 2025')
    await expect.element(field('Ends')).toHaveTextContent('30 Jun 2026')
    await expect.element(field('Took charge')).toHaveTextContent('1 Jul 2025')
  })

  it('switches between the save types, and offers each game', async () => {
    render(Page)

    await page.getByRole('radio', { name: 'Journeyman' }).click()
    await page.getByRole('radio', { name: 'Single club' }).click()

    await expect.element(page.getByRole('radio', { name: 'Single club' })).toBeChecked()
    const games = page.getByRole('group', { name: 'Game' }).getByRole('radio')
    expect(games.elements().map((radio) => radio.textContent.trim())).toEqual(['FM26', 'FM27'])
  })

  it('moves the season and the tenure with the game until they are edited', async () => {
    render(Page)

    await game('FM27').click()
    await expect.element(field('Season')).toHaveValue('2026/27')
    await expect.element(field('Took charge')).toHaveTextContent('1 Jul 2026')

    await field('Season').fill('26-27')
    await game('FM26').click()
    await expect.element(field('Season')).toHaveValue('26-27')
    await expect.element(field('Starts')).toHaveTextContent('1 Jul 2026')
  })

  it('keeps the game when the picked one is pressed again', async () => {
    render(Page)

    await game('FM26').click()

    await expect.element(game('FM26')).toBeChecked()
    await expect.element(field('Season')).toHaveValue('2025/26')
  })

  it('keeps an edited season end when the game changes', async () => {
    render(Page)

    await pickDate('Ends', '15 June 2026')
    await game('FM27').click()

    await expect.element(field('Ends')).toHaveTextContent('15 Jun 2026')
  })

  it('moves the tenure with the season start until the tenure is edited', async () => {
    render(Page)

    await pickDate('Starts', '15 July 2025')
    await expect.element(field('Took charge')).toHaveTextContent('15 Jul 2025')

    await pickDate('Took charge', '20 July 2025')
    await pickDate('Starts', '10 July 2025')
    await game('FM27').click()
    await expect.element(field('Took charge')).toHaveTextContent('20 Jul 2025')
  })

  it("lists what the save's checks refuse, and creates nothing", async () => {
    const create = vi.spyOn(activeSave, 'createSave')
    render(Page)

    await page.getByRole('button', { name: 'Start planning' }).click()

    await expect.element(page.getByRole('alert')).toBeVisible()
    expect(page.getByRole('alert').getByRole('listitem').elements().length).toBeGreaterThan(0)
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the save in one go and goes to import by default', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    render(Page)
    await fillRequired()
    await page.getByRole('radio', { name: 'Journeyman' }).click()

    await userEvent.click(page.getByRole('button', { name: 'Start planning' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/import'))
    const [bundle] = create.mock.calls[0]
    expect(bundle.save).toMatchObject({ manager_name: 'Pep Ferguson', save_type: 'journeyman' })
    expect(bundle.clubs[0]).toMatchObject({ name: 'Leyton Orient', tenure_start: '2025-07-01' })
    expect(bundle.seasons[0]).toMatchObject({ label: '2025/26' })
    expect(bundle.formations).toEqual([])
  })

  it('asks how the squad will start, importing from FM unless told otherwise', async () => {
    render(Page)

    await expect
      .element(page.getByRole('group', { name: 'How will you start the squad?' }))
      .toBeVisible()
    await expect.element(page.getByRole('radio', { name: 'Import from FM' })).toBeChecked()
    expect(page.getByRole('combobox', { name: 'Formation' }).query()).toBeNull()
  })

  it('writes the picked preset with the save when built by hand, and lands on the depth chart', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    render(Page)
    await fillRequired()
    await page.getByRole('radio', { name: 'Build it by hand' }).click()
    await expect.element(page.getByRole('combobox', { name: 'Formation' })).toHaveValue('4-4-2')
    await page.getByRole('combobox', { name: 'Formation' }).click()
    await userEvent.keyboard('{Control>}a{/Control}4-2-3-1{Enter}')

    await userEvent.click(page.getByRole('button', { name: 'Start planning' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    const [bundle] = create.mock.calls[0]
    expect(bundle.formations).toMatchObject([{ name: '4-2-3-1' }])
    expect(bundle.clubs[0].active_formation_id).toBe(bundle.formations[0].id)
    expect(takeGridOnArrival()).toBe(false)
  })

  it('opens the grid dialog on the depth chart for a custom shape', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    render(Page)
    await fillRequired()
    await page.getByRole('radio', { name: 'Build it by hand' }).click()
    await page.getByRole('combobox', { name: 'Formation' }).click()
    await userEvent.keyboard('{Control>}a{/Control}Custom{Enter}')

    await userEvent.click(page.getByRole('button', { name: 'Start planning' }))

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
    render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Start planning' }).click()

    await expect.element(page.getByRole('alert')).toBeVisible()
    expect(page.getByRole('alert').element().textContent).toContain('The store said no.')
    expect(goto).not.toHaveBeenCalled()
  })

  it('says it is creating the save while the store works', async () => {
    vi.spyOn(activeSave, 'createSave').mockReturnValue(new Promise(() => {}))
    render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Start planning' }).click()

    await expect.element(page.getByRole('button', { name: 'Creating…' })).toBeDisabled()
  })

  it('says when the save could not be created', async () => {
    vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: false, reason: 'unavailable' })
    render(Page)
    await fillRequired()

    await page.getByRole('button', { name: 'Start planning' }).click()

    await expect.element(page.getByText("Your save couldn't be created. Try again.")).toBeVisible()
  })

  it('points at the save this browser already holds instead of making another', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    render(Page)

    await expect.element(page.getByText('Load an existing save')).toBeVisible()
    await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
    await expect.element(page.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/')
    expect(page.getByRole('button', { name: 'Start planning' }).query()).toBeNull()
  })

  it('starts a new save in place of the held one, once the replace is confirmed', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    const replace = vi.spyOn(activeSave, 'replaceSave').mockResolvedValue({ ok: true })
    const create = vi.spyOn(activeSave, 'createSave')
    render(Page)

    await page.getByRole('button', { name: 'Start a new save instead' }).click()
    await expect.element(page.getByRole('heading', { name: 'Replace your save?' })).toBeVisible()
    await page.getByRole('button', { name: 'Start a new save' }).click()
    await fillRequired()
    await page.getByRole('button', { name: 'Start planning' }).click()

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/import'))
    expect(replace).toHaveBeenCalledWith(
      expect.objectContaining({ save: expect.objectContaining({ manager_name: 'Pep Ferguson' }) }),
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('keeps the held save when the replace is cancelled', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    render(Page)

    await page.getByRole('button', { name: 'Start a new save instead' }).click()
    await page.getByRole('button', { name: 'Cancel' }).click()

    await expect.element(page.getByText('Load an existing save')).toBeVisible()
    expect(page.getByRole('button', { name: 'Start planning' }).query()).toBeNull()
  })

  it.each([
    ['full', 'This browser’s storage is full.'],
    ['unavailable', 'Storing it failed.'],
  ] as const)(
    'says the old save is gone when a replace could not store the new one (%s)',
    async (reason, why) => {
      activeSave.status = 'empty'
      activeSave.replaceFailed = reason
      render(Page)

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
    render(Page)

    await expect.element(field('Manager name')).toBeVisible()
    expect(page.getByRole('alert').query()).toBeNull()
  })

  it('offers to import a save file instead of setting one up', async () => {
    render(Page)

    await expect.element(page.getByLabelText('Import a save')).toBeVisible()
  })

  it('offers no import while it points at the held save', async () => {
    activeSave.current = { revision: 0, document: newSave() }
    activeSave.status = 'ready'
    render(Page)

    await expect.element(page.getByText('Load an existing save')).toBeVisible()
    expect(page.getByLabelText('Import a save').query()).toBeNull()
  })
})
