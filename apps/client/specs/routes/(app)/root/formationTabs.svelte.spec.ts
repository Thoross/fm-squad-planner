import {
  activeName,
  club,
  drain,
  given,
  gridDialog,
  resetDoc,
  resetStore,
  tab,
  tabNames,
} from '#specs/fixtures/(app)/+page/utils.ts'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { shared } from '#specs/utils/mocks.ts'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import { render } from 'vitest-browser-svelte'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { page, userEvent } from 'vite-plus/test/browser'
import { named } from '#specs/lib/players/testing/named.ts'

const store: ScriptedStore = shared.store

beforeEach(resetDoc(activeSave))

afterEach(resetStore(store))

describe('the formation tabs', () => {
  it('lists the formations in tab order with the active one open', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1')
    await render(Page)

    expect(tabNames(page)).toEqual(['4-4-2', '4-2-3-1'])
    await expect.element(tab('4-4-2')).toHaveAttribute('aria-selected', 'true')
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '-1')
    await expect.element(page.getByRole('tabpanel').first()).toBeVisible()
  })

  it('moves the active formation when a tab is picked', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1')
    await render(Page)

    await tab('4-2-3-1').click()

    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName(activeSave)).toBe('4-2-3-1')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    // Picking the open tab again writes nothing.
    await drain(store)
    await tab('4-2-3-1').click()
    expect(store.sent).toEqual([])
  })

  it('moves focus along the tabs with the arrows, and opens one on Enter or Space only', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1', '3-4-3')
    await render(Page)
    await tab('4-4-2').click()
    await drain(store)

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    expect(activeName(activeSave)).toBe('4-4-2')
    expect(store.sent).toEqual([])
    await userEvent.keyboard('{Enter}')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName(activeSave)).toBe('4-2-3-1')

    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    // + Add formation… is last in the arrow order.
    await expect.element(named('tab', 'Add formation…')).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(tab('3-4-3')).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(activeName(activeSave)).toBe('3-4-3')
  })

  it('offers the first tab when none is active', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1')
    activeSave.edit([
      { op: 'update', entity: 'club', row: { ...club(activeSave), active_formation_id: null } },
    ])
    await render(Page)

    await expect
      .element(page.getByText('Pick a tab to make it the active formation.'))
      .toBeVisible()
    // With none open, bits-ui's Tabs leave every tab reachable.
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '0')
  })

  it('appends a formation from "+", opens it and makes it active', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)

    await named('tab', 'Add formation…').click()
    await gridDialog(page).getByRole('button', { name: '5-3-2 (wing-backs)' }).click()
    await page.getByLabelText('Name', { exact: true }).fill('Back five')
    await named('button', 'Save formation').click()

    expect(tabNames(page)).toEqual(['4-4-2', 'Back five'])
    await expect.element(tab('Back five')).toHaveAttribute('aria-selected', 'true')
    expect(activeName(activeSave)).toBe('Back five')
  })

  it('allows the same shape twice', async () => {
    await given(store, activeSave, '4-4-2', '4-4-2')
    await render(Page)

    expect(tabNames(page)).toEqual(['4-4-2', '4-4-2'])
  })
})
