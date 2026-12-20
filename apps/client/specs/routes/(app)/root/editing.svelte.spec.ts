/* jscpd:ignore-start */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test'
import { doc, drain, given, tab, tabNames } from '#specs/fixtures/(app)/+page/utils.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { shared } from '../../../utils/mocks.ts'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import { render } from 'vitest-browser-svelte'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { page, userEvent } from 'vite-plus/test/browser'
import { named } from '#specs/lib/players/testing/named.ts'
import { refusedFormationEdit } from '#specs/lib/formations/testing/refused-edit.ts'

const store: ScriptedStore = shared.store

beforeEach(async () => {
  await activeSave.boot()
  // The one save lives across tests: strip the formations each one may have added.
  const document = doc(activeSave)
  document.formations = []
  document.formation_positions = []
  document.depth_slots = []
  document.clubs[0].active_formation_id = null
})

afterEach(async () => {
  vi.restoreAllMocks()
  await drain(store)
})
/* jscpd:ignore-end */

describe('editing a tab', () => {
  it('renames the open tab', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)

    await named('button', 'Rename…').click()
    const name = page.getByLabelText('Name', { exact: true })
    await expect.element(name).toHaveValue('4-4-2')
    await name.fill('  ')
    await expect.element(named('button', 'Rename')).toBeDisabled()
    await name.fill('Plan A')
    await named('button', 'Rename').click()

    await expect.element(tab('Plan A')).toBeVisible()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the rename with nothing changed on Esc', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)
    await named('button', 'Rename…').click()
    await page.getByLabelText('Name', { exact: true }).fill('Plan A')

    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    expect(tabNames(page)).toEqual(['4-4-2'])
  })

  it('ignores Enter on a blank name', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)
    await named('button', 'Rename…').click()
    await page.getByLabelText('Name', { exact: true }).fill(' ')

    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(store.sent).toEqual([])
  })

  it('moves the open tab left and right, never past an end', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1')
    await render(Page)

    // Both sit in More ▾, right of the tabs.
    await named('button', 'More').click()
    await expect.element(named('menuitem', 'Move left')).toHaveAttribute('aria-disabled', 'true')
    await named('menuitem', 'Move right').click()
    expect(tabNames(page)).toEqual(['4-2-3-1', '4-4-2'])
    await named('button', 'More').click()
    await expect.element(named('menuitem', 'Move right')).toHaveAttribute('aria-disabled', 'true')
    await named('menuitem', 'Move left').click()
    expect(tabNames(page)).toEqual(['4-4-2', '4-2-3-1'])
  })

  it("says why an edit wasn't made", async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1')
    await render(Page)

    activeSave.reloading = true
    await tab('4-2-3-1').click()
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')

    activeSave.reloading = false
    vi.spyOn(activeSave, 'edit').mockReturnValueOnce(refusedFormationEdit())
    await named('button', 'Rename…').click()
    await named('button', 'Rename').click()
    await expect.element(page.getByRole('alert').first()).toHaveTextContent('The store said no.')
    await expect.element(page.getByRole('dialog')).toBeVisible()
  })
})
