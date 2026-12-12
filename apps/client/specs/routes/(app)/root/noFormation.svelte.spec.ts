import { PRESETS } from '#lib/formations/presets.ts'
import { openGridOnArrival } from '#lib/shell/arrival.ts'
import {
  activeName,
  cardCodes,
  gridDialog,
  resetDoc,
  resetStore,
  tab,
} from '#specs/fixtures/(app)/+page/utils.ts'
import { named } from '#specs/lib/players/testing/named.ts'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { afterEach, beforeEach, describe, it, expect, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { page, userEvent } from 'vite-plus/test/browser'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { shared } from '../../../utils/mocks.ts'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'

const store: ScriptedStore = shared.store

beforeEach(resetDoc(activeSave))

afterEach(resetStore(store))

describe('a club with no formation', () => {
  it('asks for a shape: the ten presets and Custom…', async () => {
    await render(Page)

    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    // The bare pitch is drawn under it, with no cards and no panel.
    expect(document.querySelector('[data-slot="pitch"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="position-card"]')).toBeNull()
    const choices = page.getByRole('group', { name: 'Presets' }).getByRole('button')
    expect(choices.elements().map((el) => el.textContent.trim())).toEqual([
      ...PRESETS.map((p) => p.name),
      'Custom…',
    ])
    expect(page.getByRole('tab').elements()).toEqual([])
  })

  it('makes a picked preset its first, active formation', async () => {
    await render(Page)

    await named('button', '4-2-3-1').click()

    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName(activeSave)).toBe('4-2-3-1')
    // The pitch reads attack first, each line left to right.
    expect(cardCodes(page)).toEqual('ST AML AMC AMR DML DMR DL DCL DCR DR GK'.split(' '))
    expect(shared.store.sent).toHaveLength(1)
  })

  it('opens the grid dialog from Custom…', async () => {
    await render(Page)

    await named('button', 'Custom…').click()
    await expect.element(gridDialog(page)).toBeVisible()
    await gridDialog(page).getByRole('button', { name: '3-4-3' }).click()
    await named('button', 'Save formation').click()

    await expect.element(tab('3-4-3')).toHaveAttribute('aria-selected', 'true')
    expect(activeName(activeSave)).toBe('3-4-3')
  })

  it('opens the grid dialog on arrival when setup asked for it, once', async () => {
    openGridOnArrival()
    const first = await render(Page)
    await expect.element(gridDialog(page)).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await first.unmount()

    await render(Page)
    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    await expect.element(gridDialog(page)).not.toBeInTheDocument()
  })
})
