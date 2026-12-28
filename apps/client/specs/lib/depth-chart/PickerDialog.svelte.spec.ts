// The depth chart's picker (ADR 0007 §1): the one select in a modal, opened
// with its list open. In real Chromium.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import PickerDialog from '#lib/depth-chart/PickerDialog.svelte'

const OPTIONS = [
  { key: 'amc', label: 'AMC #1', detail: 'empty' },
  { key: 'st', label: 'ST #1', detail: 'out of position · empty' },
]

/** The button the picker gives focus back to. */
function origin() {
  const button = document.createElement('button')
  button.id = 'opener'
  button.textContent = 'Opener'
  document.body.append(button)
  return button
}

afterEach(() => document.getElementById('opener')?.remove())

async function renderPicker() {
  origin()
  const props = {
    open: true,
    title: 'Place Kai Havertz at…',
    label: 'Slot',
    options: OPTIONS,
    onpick: vi.fn(),
    returnFocus: 'opener',
  }
  await render(PickerDialog, props)
  return props
}

const search = () => page.getByRole('combobox', { name: 'Slot' })
const dialog = () => page.getByRole('dialog', { name: 'Place Kai Havertz at…' })

describe('the picker', () => {
  it('opens with its list open and focus in the search', async () => {
    await renderPicker()
    await expect.element(dialog()).toBeVisible()
    await expect.element(search()).toHaveFocus()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByRole('option', { name: /AMC #1/ })).toBeVisible()
  })

  it('hands back the pick, closes, and gives focus back to what opened it', async () => {
    const props = await renderPicker()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(props.onpick).toHaveBeenCalledWith('st')
    await expect.element(dialog()).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })

  it('closes on Esc once the list is closed, picking nothing', async () => {
    const props = await renderPicker()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(props.onpick).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })
})
