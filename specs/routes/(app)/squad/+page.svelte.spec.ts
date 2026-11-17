import { page } from 'vitest/browser'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/squad/+page.svelte'
import { newSave, player } from '../../../lib/storage/testing/fixtures'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../testing/mock-active-save')).mockActiveSave(importOriginal),
)

afterEach(() => {
  activeSave.current = null
})

describe('the squad screen', () => {
  it('offers import when the squad is empty', async () => {
    const bundle = newSave()
    activeSave.current = { revision: 0, document: { ...bundle, players: [] } }
    render(Page)

    await expect.element(page.getByText('No players yet.')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Import a squad from FM' }))
      .toHaveAttribute('href', '/import')
  })

  it("lists the active club's players", async () => {
    const bundle = newSave()
    const elsewhere = player(crypto.randomUUID(), 'At Another Club')
    activeSave.current = {
      revision: 0,
      document: { ...bundle, players: [...bundle.players, elsewhere] },
    }
    render(Page)

    const names = page
      .getByRole('listitem')
      .elements()
      .map((li) => li.textContent)
    expect(names).toEqual(['Alan Able', 'Bob Baker'])
  })

  it('shows an empty squad before a save is loaded', async () => {
    render(Page)

    await expect.element(page.getByText('No players yet.')).toBeVisible()
  })
})
