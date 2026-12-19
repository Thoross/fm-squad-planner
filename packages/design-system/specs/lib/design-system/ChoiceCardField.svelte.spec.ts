// Choice Cards: a named group of radios, each card named by its title and
// described by its hint, the picked one bound to `value`.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import ChoiceCardField from '#lib/design-system/ChoiceCardField.svelte'
import '../../../src/styles.css'

const choices = [
  { key: 'import', label: 'Import from FM', hint: 'Paste your squad from the game.' },
  { key: 'by_hand', label: 'Build it by hand', hint: 'Pick a formation and add players.' },
] as const

describe('choice cards', () => {
  it('is a radio group under its legend, each card named and described', async () => {
    await render(ChoiceCardField, {
      legend: 'Squad',
      name: 'squad',
      id: 'squad',
      choices,
      value: 'import',
    })

    const group = page.getByRole('group', { name: 'Squad' })
    await expect.element(group).toBeVisible()
    const card = group.getByRole('radio', { name: 'Build it by hand' })
    await expect.element(card).toHaveAccessibleDescription('Pick a formation and add players.')
    await expect.element(group.getByRole('radio', { name: 'Import from FM' })).toBeChecked()
  })

  it('picks the card that is clicked', async () => {
    await render(ChoiceCardField, {
      legend: 'Squad',
      name: 'squad',
      id: 'squad',
      choices,
      value: 'import',
    })

    await page.getByText('Build it by hand').click()

    await expect.element(page.getByRole('radio', { name: 'Build it by hand' })).toBeChecked()
    await expect.element(page.getByRole('radio', { name: 'Import from FM' })).not.toBeChecked()
    // The picked card fills with `selected`; the other stays clear.
    const fill = (title: string) =>
      getComputedStyle(page.getByText(title).element().closest('[data-slot=field-label]')!)
        .backgroundColor
    expect(fill('Build it by hand')).not.toBe(fill('Import from FM'))
  })
})
