// The setup form (ADR 0009 §7) over a stubbed active save: what it asks, its
// defaults, and what it does with the answer.
import { page, userEvent } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import { goto } from '$app/navigation'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../src/routes/new/+page.svelte'
import { newSave } from '../../lib/storage/testing/fixtures'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../testing/mock-active-save')).mockActiveSave(importOriginal),
)
vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

const field = (name: string) => page.getByLabelText(name, { exact: true })
const game = (label: string) => page.getByRole('radio', { name: label, exact: true })

afterEach(() => {
  activeSave.status = 'booting'
  activeSave.current = null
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
    await expect.element(field('Starts')).toHaveValue('2025-07-01')
    await expect.element(field('Ends')).toHaveValue('2026-06-30')
    await expect.element(field('Took charge')).toHaveValue('2025-07-01')
  })

  it('switches between the save types, and offers each game', async () => {
    render(Page)

    await page.getByRole('radio', { name: 'Journeyman' }).click()
    await page.getByRole('radio', { name: 'Single club' }).click()

    await expect.element(page.getByRole('radio', { name: 'Single club' })).toBeChecked()
    const games = page.getByRole('group', { name: 'Game' }).getByRole('radio')
    expect(games.elements().map((radio) => (radio as HTMLInputElement).value)).toEqual([
      'FM26',
      'FM27',
    ])
  })

  it('moves the season and the tenure with the game until they are edited', async () => {
    render(Page)

    await game('FM27').click()
    await expect.element(field('Season')).toHaveValue('2026/27')
    await expect.element(field('Took charge')).toHaveValue('2026-07-01')

    await field('Season').fill('26-27')
    await game('FM26').click()
    await expect.element(field('Season')).toHaveValue('26-27')
    await expect.element(field('Starts')).toHaveValue('2026-07-01')
  })

  it('keeps an edited season end when the game changes', async () => {
    render(Page)

    await field('Ends').fill('2026-05-31')
    await game('FM27').click()

    await expect.element(field('Ends')).toHaveValue('2026-05-31')
  })

  it('moves the tenure with the season start until the tenure is edited', async () => {
    render(Page)

    await field('Starts').fill('2025-08-01')
    await expect.element(field('Took charge')).toHaveValue('2025-08-01')

    await field('Took charge').fill('2025-09-15')
    await field('Starts').fill('2025-07-15')
    await game('FM27').click()
    await expect.element(field('Took charge')).toHaveValue('2025-09-15')
  })

  it("lists what the save's checks refuse, and creates nothing", async () => {
    const create = vi.spyOn(activeSave, 'createSave')
    render(Page)

    await page.getByRole('button', { name: 'Start planning' }).click()

    await expect.element(page.getByRole('alert')).toBeVisible()
    expect(page.getByRole('alert').getByRole('listitem').elements().length).toBeGreaterThan(0)
    expect(create).not.toHaveBeenCalled()
  })

  it('creates the save in one go and lands on the squad', async () => {
    const create = vi.spyOn(activeSave, 'createSave').mockResolvedValue({ ok: true })
    render(Page)
    await fillRequired()
    await page.getByRole('radio', { name: 'Journeyman' }).click()

    await userEvent.click(page.getByRole('button', { name: 'Start planning' }))

    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/squad'))
    const [bundle] = create.mock.calls[0]
    expect(bundle.save).toMatchObject({ manager_name: 'Pep Ferguson', save_type: 'journeyman' })
    expect(bundle.clubs[0]).toMatchObject({ name: 'Leyton Orient', tenure_start: '2025-07-01' })
    expect(bundle.seasons[0]).toMatchObject({ label: '2025/26' })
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

    await expect.element(page.getByText('This browser already holds a save.')).toBeVisible()
    await expect.element(page.getByText('Test United · 2026/27')).toBeVisible()
    await expect.element(page.getByRole('link', { name: 'Open it' })).toHaveAttribute('href', '/')
    expect(page.getByRole('button', { name: 'Start planning' }).query()).toBeNull()
  })
})
