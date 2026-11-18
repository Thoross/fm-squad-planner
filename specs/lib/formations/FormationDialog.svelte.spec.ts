// The grid dialog (ADR 0019 §§4, 7) on its own: what it offers, how the name
// follows the grid, and when Save is refused.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import FormationDialog from '#lib/formations/FormationDialog.svelte'
import type { EditResult } from '#lib/save/active-save.svelte.ts'
import { named } from '../players/testing/named.ts'

const dialog = () => page.getByRole('dialog', { name: 'New formation' })
const nameField = () => page.getByLabelText('Name', { exact: true })
const cell = (code: string) => page.getByRole('gridcell', { name: new RegExp(`^${code},`) })
const count = () => page.getByRole('status')
const saveButton = () => named('button', 'Save formation')
const preset = (name: string) => named('button', name)
const chosen = () =>
  page
    .getByRole('gridcell', { selected: true })
    .elements()
    .map((el) => el.dataset.code)

function open(onsave = vi.fn((): EditResult => ({ ok: true }))) {
  render(FormationDialog, { open: true, onsave })
  return onsave
}

describe('the grid dialog', () => {
  it('opens on an empty grid with nothing to name or save', async () => {
    open()

    await expect.element(dialog()).toBeVisible()
    await expect.element(nameField()).toHaveValue('')
    await expect.element(count()).toHaveTextContent('0 of 11 · Pick 11 positions.')
    await expect.element(saveButton()).toBeDisabled()
  })

  it('lists the ten presets above the grid, and picking one fills it and names it', async () => {
    open()

    const presets = page.getByRole('group', { name: 'Presets' }).getByRole('button')
    expect(presets.elements()).toHaveLength(10)
    await preset('4-2-3-1').click()

    expect(chosen()).toEqual(
      expect.arrayContaining([
        'GK',
        'DL',
        'DCL',
        'DCR',
        'DR',
        'DML',
        'DMR',
        'AML',
        'AMC',
        'AMR',
        'ST',
      ]),
    )
    await expect.element(nameField()).toHaveValue('4-2-3-1')
    await expect.element(preset('4-2-3-1')).toHaveAttribute('aria-pressed', 'true')
    expect(count().element().textContent.trim()).toBe('11 of 11')
    await expect.element(saveButton()).toBeEnabled()
  })

  it('names a set no preset matches by its bands, and counts past eleven', async () => {
    open()
    await preset('4-3-3 (flat three)').click()

    await cell('AML').click()
    await cell('AMR').click()
    await cell('AMCL').click()
    await cell('AMCR').click()
    await expect.element(nameField()).toHaveValue('4-3-2-1')
    await expect.element(preset('4-3-3 (flat three)')).toHaveAttribute('aria-pressed', 'false')

    await cell('MR').click()
    await expect.element(count()).toHaveTextContent('12 of 11 · Take 1 position off.')
    await expect.element(saveButton()).toBeDisabled()
  })

  it('refuses eleven with no GK', async () => {
    open()
    await preset('4-4-2').click()
    await cell('GK').click()
    await cell('MC').click()

    await expect.element(count()).toHaveTextContent('11 of 11 · A formation needs a GK.')
    await expect.element(saveButton()).toBeDisabled()
  })

  it('keeps a typed name as the grid changes', async () => {
    open()
    await preset('4-4-2').click()

    await nameField().fill('Plan A')
    await preset('3-4-3').click()
    await cell('ST').click()

    await expect.element(nameField()).toHaveValue('Plan A')
  })

  it('stays empty once cleared, follows the grid, and refills on the next change', async () => {
    const onsave = open()
    await preset('4-4-2').click()
    await nameField().fill('Plan A')

    // Backspace to empty, then once more: the field never refills under the keys.
    await nameField().click()
    await userEvent.keyboard('{End}' + '{Backspace}'.repeat(7))
    await expect.element(nameField()).toHaveValue('')
    await expect.element(nameField()).toHaveAttribute('placeholder', '4-4-2')

    await preset('3-4-3').click()
    await expect.element(nameField()).toHaveValue('3-4-3')
    await cell('ST').click()
    await cell('STL').click()
    await expect.element(nameField()).toHaveValue('3-4-2-1')

    await nameField().clear()
    await saveButton().click()
    expect(onsave).toHaveBeenCalledWith('3-4-2-1', expect.any(Array))
  })

  it('saves the name and the set, then closes', async () => {
    const onsave = open()
    await preset('4-4-2 diamond').click()
    await nameField().fill('Diamond')

    await saveButton().click()

    expect(onsave).toHaveBeenCalledWith(
      'Diamond',
      expect.arrayContaining(['GK', 'DM', 'AMC', 'STL', 'STR']),
    )
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('saves from Enter in the name', async () => {
    const onsave = open()
    await preset('4-4-2').click()
    await nameField().click()

    await userEvent.keyboard('{Enter}')

    expect(onsave).toHaveBeenCalledWith('4-4-2', expect.any(Array))
  })

  it('refuses Enter from the grid until the shape is right', async () => {
    const onsave = open()
    await cell('GK').click()

    await userEvent.keyboard('{Enter}')

    expect(onsave).not.toHaveBeenCalled()
    await expect.element(dialog()).toBeVisible()
  })

  it('saves the grid name for a Name of only spaces', async () => {
    const onsave = open()
    await preset('4-4-2').click()
    await nameField().fill('   ')

    await saveButton().click()

    expect(onsave).toHaveBeenCalledWith('4-4-2', expect.any(Array))
  })

  it('stays open and says why when the edit is refused', async () => {
    const onsave = open(
      vi
        .fn((): EditResult => ({ ok: false, reason: 'reloading' }))
        .mockReturnValueOnce({
          ok: false,
          reason: 'invalid',
          rejections: [
            {
              entity: 'formation',
              id: null,
              label: null,
              index: null,
              rule: 'shape',
              path: [],
              message: 'The store said no.',
            },
          ],
        }),
    )
    await preset('4-4-2').click()

    await saveButton().click()
    await expect.element(page.getByRole('alert')).toHaveTextContent('The store said no.')
    await saveButton().click()
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Save again in a moment.')
    expect(onsave).toHaveBeenCalledTimes(2)
  })

  it('starts afresh when opened again after closing', async () => {
    const screen = await render(FormationDialog, { open: true, onsave: () => ({ ok: true }) })
    await preset('4-4-2').click()
    await nameField().fill('Plan A')

    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).not.toBeInTheDocument()
    await screen.rerender({ open: true })

    await expect.element(nameField()).toHaveValue('')
    await expect.element(count()).toHaveTextContent('0 of 11 · Pick 11 positions.')
  })
})
