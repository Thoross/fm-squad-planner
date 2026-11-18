import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/settings/+page.svelte'
import { appliedFor, type ScriptedStore } from '../../../lib/save/testing/scripted-store'

// The one active save, over a scripted store that loads a fixture save, so
// edits go through the real queue.
const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../../../lib/save/testing/scripted-store')
  const { newSave } = await import('../../../lib/storage/testing/fixtures')
  const store = scriptedStore()
  shared.store = store
  // Stored, as the store would return it: the save row has a version.
  const fresh = newSave()
  const bundle = { ...fresh, save: { ...fresh.save, version: 1 } }
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve({ revision: 0, document: structuredClone(bundle) }),
  )
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
    }),
  }
})

const { store } = shared

const saveType = () => page.getByRole('combobox', { name: 'Save type' })
const game = () => page.getByRole('combobox', { name: 'Game' })
const saved = () => activeSave.current?.document.save

/** Store every batch sent so far, as the local store would. */
function storeSent(): void {
  for (const sent of store.sent.splice(0)) {
    sent.resolve(appliedFor(sent.batch, 1))
  }
}

beforeEach(() => activeSave.boot())
afterEach(() =>
  vi.waitFor(() => {
    storeSent()
    expect(activeSave.saving).toBe('idle')
  }),
)

it('names the screen', async () => {
  render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Save settings')
})

it('shows the active season’s settings beneath the save’s', async () => {
  render(Page)

  await expect
    .element(page.getByRole('heading', { level: 2, name: 'Season settings' }))
    .toBeVisible()
  await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2026/27')
})

it('shows only the heading while no save is loaded', async () => {
  const loaded = activeSave.current
  activeSave.current = null
  render(Page)

  await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
  expect(page.getByRole('combobox').query()).toBeNull()
  activeSave.current = loaded
})

describe('the save type', () => {
  it('shows the save’s type through the one select, which cannot be cleared', async () => {
    render(Page)

    await expect.element(saveType()).toHaveValue('Single club')
    await expect
      .element(page.getByText('One club for the whole save. Club switching stays hidden.'))
      .toBeVisible()
    expect(page.getByRole('button', { name: /Clear/ }).query()).toBeNull()
  })

  it('can be changed to journeyman and back, saving each change', async () => {
    render(Page)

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
    storeSent()

    await userEvent.keyboard('single')
    await userEvent.tab()
    await expect.element(saveType()).toHaveValue('Single club')
    expect(saved()?.save_type).toBe('single_club')
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
  })
})

describe('the game label', () => {
  it('is picked through the one select and saved', async () => {
    render(Page)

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
    render(Page)
    const before = saved()

    await userEvent.click(game())
    await userEvent.keyboard('27{Enter}')
    expect(saved()).toEqual({ ...before, game_label: 'FM27' })
    await userEvent.keyboard('26{Enter}')
  })
})
