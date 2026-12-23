import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/settings/+page.svelte'
import { acknowledgeWrites, settleWrites, shared } from '#specs/utils/mocks.ts'

// The one active save, over a scripted store that loads a fixture save, so
// edits go through the real queue.
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const { mockActiveSave } = await import('#specs/utils/mocks.ts')
  const { newSave } = await import('#specs/fixtures/newSave.ts')
  // Stored, as the store would return it: the save row has a version.
  const fresh = newSave()
  return mockActiveSave(importOriginal, { ...fresh, save: { ...fresh.save, version: 1 } })
})

const { store } = shared

const saveType = () => page.getByRole('combobox', { name: 'Save type' })
const game = () => page.getByRole('combobox', { name: 'Game' })
const saved = () => activeSave.current?.document.save

beforeEach(() => activeSave.boot())
afterEach(() => settleWrites(activeSave, store))

it('names the screen', async () => {
  await render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Save settings')
})

it('shows the active season’s settings beneath the save’s', async () => {
  await render(Page)

  await expect
    .element(page.getByRole('heading', { level: 2, name: 'Season settings' }))
    .toBeVisible()
  await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2026/27')
  await expect.element(page.getByRole('textbox', { name: 'League' })).toBeVisible()
  await expect.element(page.getByRole('spinbutton', { name: 'Wage budget' })).toBeVisible()
  for (const gone of ['Registration limits', 'Who counts', 'Registered squad']) {
    expect(page.getByRole('heading', { name: gone }).query()).toBeNull()
  }
})

it('shows only the heading while no save is loaded', async () => {
  const loaded = activeSave.current
  activeSave.current = null
  await render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(page.getByRole('combobox').query()).toBeNull()
  activeSave.current = loaded
})

describe('the save name', () => {
  const name = () => page.getByRole('textbox', { name: 'Save name' })

  it('is renamed in one ordinary batch, trimmed, once the field is left', async () => {
    await render(Page)
    await expect.element(name()).toHaveValue('Test Manager')

    await name().fill(' Road to Europe ')
    await userEvent.tab()

    await expect.element(name()).toHaveValue('Road to Europe')
    expect(saved()).toMatchObject({ name: 'Road to Europe', manager_name: 'Test Manager' })
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0].batch.writes).toEqual([
      expect.objectContaining({
        op: 'update',
        entity: 'save',
        row: expect.objectContaining({ name: 'Road to Europe' }),
      }),
    ])
  })

  it('sends nothing when the name is the same once trimmed', async () => {
    await render(Page)
    const before = saved()!.name

    await name().fill(`${before} `)
    await userEvent.tab()

    await expect.element(name()).toHaveValue(before)
    expect(store.sent).toHaveLength(0)
  })

  it('goes back to the stored name when a reload refuses the rename', async () => {
    await render(Page)
    const before = saved()!.name
    activeSave.reloading = true

    await name().fill('Lost')
    await userEvent.tab()

    await expect.element(name()).toHaveValue(before)
    activeSave.reloading = false
  })

  it('refuses a blank name and keeps the old one', async () => {
    await render(Page)
    const before = saved()?.name

    await name().fill('  ')
    await userEvent.tab()

    await expect.element(name()).toHaveAccessibleDescription('A save needs a name.')
    expect(saved()?.name).toBe(before)
    expect(store.sent).toHaveLength(0)

    await name().fill('First career')
    await userEvent.tab()
    expect(page.getByText('A save needs a name.').query()).toBeNull()
    expect(saved()?.name).toBe('First career')
  })
})

describe('the save type', () => {
  it('shows the save’s type through the one select, which cannot be cleared', async () => {
    await render(Page)

    await expect.element(saveType()).toHaveValue('Single club')
    await expect
      .element(page.getByText('One club for the whole save. Club switching stays hidden.'))
      .toBeVisible()
    expect(page.getByRole('button', { name: /Clear/ }).query()).toBeNull()
  })

  it('can be changed to journeyman and back, saving each change', async () => {
    await render(Page)

    await userEvent.click(saveType())
    await userEvent.keyboard('journ{Enter}')
    await expect.element(saveType()).toHaveValue('Journeyman')
    expect(saved()?.save_type).toBe('journeyman')
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0].batch.writes).toEqual([
      expect.objectContaining({
        op: 'update',
        entity: 'save',
        row: expect.objectContaining({ save_type: 'journeyman' }),
      }),
    ])
    acknowledgeWrites(store)

    await userEvent.keyboard('single')
    await userEvent.tab()
    await expect.element(saveType()).toHaveValue('Single club')
    expect(saved()?.save_type).toBe('single_club')
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
  })
})

describe('the game label', () => {
  it('is picked through the one select and saved', async () => {
    await render(Page)

    await expect.element(game()).toHaveValue('FM26')
    await userEvent.click(game())
    await userEvent.keyboard('27{Enter}')
    await expect.element(game()).toHaveValue('FM27')
    expect(saved()?.game_label).toBe('FM27')
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))

    await userEvent.keyboard('26{Enter}')
    expect(saved()?.game_label).toBe('FM26')
  })

  it('keeps the save’s season and type when it changes', async () => {
    await render(Page)
    const before = saved()

    await userEvent.click(game())
    await userEvent.keyboard('27{Enter}')
    expect(saved()).toEqual({ ...before, game_label: 'FM27' })
    await userEvent.keyboard('26{Enter}')
  })
})

describe('the currency', () => {
  const currency = () => page.getByRole('combobox', { name: 'Currency' })

  it('shows the save’s currency, and says amounts are never converted', async () => {
    await render(Page)

    await expect.element(currency()).toHaveValue('GBP (£)')
    await expect
      .element(
        page.getByText(
          'Shown on every wage, fee and budget in this save. Amounts are never converted.',
        ),
      )
      .toBeVisible()
  })

  it('is picked through the one select and saved', async () => {
    await render(Page)

    await userEvent.click(currency())
    await userEvent.keyboard('EUR{Enter}')
    await expect.element(currency()).toHaveValue('EUR (€)')
    expect(saved()?.display_currency).toBe('EUR')
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0].batch.writes).toEqual([
      expect.objectContaining({ row: expect.objectContaining({ display_currency: 'EUR' }) }),
    ])
    acknowledgeWrites(store)

    await userEvent.keyboard('GBP{Enter}')
    expect(saved()?.display_currency).toBe('GBP')
  })
})
