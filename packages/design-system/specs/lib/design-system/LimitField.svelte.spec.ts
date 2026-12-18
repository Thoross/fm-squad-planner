// A registration limit: a whole-number input whose live count describes it,
// marked as well as coloured, so colour never carries the status alone.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import LimitField from '#lib/design-system/LimitField.svelte'

const input = () => page.getByRole('spinbutton', { name: 'Squad maximum' })
const count = () => document.getElementById('squad-count')!

describe('a limit field', () => {
  it('is described by its count', async () => {
    await render(LimitField, {
      id: 'squad',
      label: 'Squad maximum',
      value: 25,
      count: '24 counted · ok',
      status: 'ok',
    })

    await expect.element(input()).toHaveValue(25)
    await expect.element(input()).toHaveAccessibleDescription('24 counted · ok')
  })

  it.each([
    ['ok', '✓'],
    ['at', '✓'],
    ['maybe', '?'],
    ['over', '✕'],
    ['under', '✕'],
  ] as const)('marks %s with %s', async (status, marker) => {
    await render(LimitField, { id: 'squad', label: 'Squad maximum', count: '3 counted', status })

    await expect.element(input()).toBeVisible()
    expect(count().dataset.status).toBe(status)
    expect(count().textContent?.trim().startsWith(marker)).toBe(true)
  })

  it('shows the count with no marker while no limit is set', async () => {
    await render(LimitField, {
      id: 'squad',
      label: 'Squad maximum',
      value: null,
      count: '22 counted',
    })

    await expect.element(input()).toHaveAccessibleDescription('22 counted')
    expect(count().dataset.status).toBe('unset')
    expect(count().querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('shows no marker and no count description without a count', async () => {
    await render(LimitField, { id: 'squad', label: 'Squad maximum', value: null })

    await expect.element(input()).toHaveValue(null)
    await expect.element(input()).not.toHaveAccessibleDescription()
    expect(document.getElementById('squad-count')).toBeNull()
  })
})
