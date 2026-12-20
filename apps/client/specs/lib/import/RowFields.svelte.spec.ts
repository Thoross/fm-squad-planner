// A row's fields in the detail pane (ADR 0016 §4) in real Chromium: each of
// the create form's controls hands its change back as an edit.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import RowFields from '#lib/import/RowFields.svelte'
import { rowFieldsOf } from '#lib/import/row-fields.ts'
import { raw } from './testing/club'

async function renderFields() {
  const onedit = vi.fn()
  await render(RowFields, { fields: rowFieldsOf(raw('Ann'), {}), rejections: [], onedit })
  return onedit
}

describe('the row’s fields', () => {
  it('hands each control’s change back as an edit', async () => {
    const onedit = await renderFields()

    await page.getByRole('combobox', { name: 'Nationality' }).click()
    await userEvent.keyboard('France{Enter}')
    await page.getByRole('slider', { name: 'Current ability' }).click()
    await userEvent.keyboard('{ArrowRight}')
    await page.getByRole('switch', { name: 'Youth scale' }).click()
    await page.getByRole('slider', { name: 'Potential floor' }).click()
    await userEvent.keyboard('{ArrowLeft}')
    await page.getByRole('slider', { name: 'Potential ceiling' }).click()
    await userEvent.keyboard('{ArrowRight}')
    await page.getByRole('gridcell', { name: /^DM,/ }).click()
    await page.getByRole('combobox', { name: 'Starting XI slot' }).click()
    await userEvent.keyboard('ST{Enter}')

    const edits = onedit.mock.calls.map(([edit]) => Object.keys(edit).join('+'))
    expect(new Set(edits)).toEqual(
      new Set([
        'nationality',
        'current_ability_stars',
        'current_ability_scale',
        'potential_floor',
        'potential_ceiling',
        'positions',
        'selected_slot',
      ]),
    )
    expect(onedit).toHaveBeenCalledWith({ nationality: 'FR' })
    expect(onedit).toHaveBeenCalledWith({ current_ability_scale: 'youth' })
    expect(onedit).toHaveBeenCalledWith({ selected_slot: 'ST' })
  })
})

describe('age', () => {
  it('is bounded to 14–50, the range shared accepts', async () => {
    await renderFields()
    const age = page.getByRole('spinbutton', { name: 'Age' })
    await expect.element(age).toHaveAttribute('min', '14')
    await expect.element(age).toHaveAttribute('max', '50')
  })
})
