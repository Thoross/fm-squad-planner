// An active filter: its label, and a × that removes it.
import { page, userEvent } from 'vite-plus/test/browser'
import { expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import FilterChip from '#lib/design-system/FilterChip.svelte'

it('shows its label and removes itself from the ×', async () => {
  const onremove = vi.fn()
  await render(FilterChip, { label: 'Registration: Foreign', onremove })

  await expect.element(page.getByText('Registration: Foreign')).toBeVisible()
  await userEvent.click(page.getByRole('button', { name: 'Remove Registration: Foreign' }))
  expect(onremove).toHaveBeenCalledOnce()
})

it('gives the × a 24px hit area', async () => {
  await render(FilterChip, { label: 'Position: DC', onremove: () => {} })

  const remove = page.getByRole('button', { name: 'Remove Position: DC' }).element()
  const { width, height } = remove.getBoundingClientRect()
  expect(Math.min(width, height)).toBeGreaterThanOrEqual(24)
})
