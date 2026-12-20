// The changes table (Figma 93-2, Change Row) in real Chromium: each change as
// the squad has it and as the file would leave it, ability as stars, a drop
// flagged, and a kept field listed as Keeping … · Undo.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import Changes from '#lib/import/Changes.svelte'
import type { FieldChange } from '#lib/import/propose.ts'

const ca: FieldChange = {
  field: 'current_ability',
  from: { current_ability_stars: 5, current_ability_scale: 'first_team' },
  to: { current_ability_stars: 4.5, current_ability_scale: 'first_team' },
  lower: true,
  comparable: true,
}
const hierarchy: FieldChange = {
  field: 'hierarchy',
  from: 'influential',
  to: 'highly_influential',
  lower: false,
  comparable: true,
}

describe('the changes table', () => {
  it('lists each change under Player field · Current squad · Import file, with Keep', async () => {
    const onkeep = vi.fn()
    await render(Changes, {
      diff: [ca, hierarchy],
      kept: [],
      currency: 'GBP',
      onkeep,
      onundo: vi.fn(),
    })

    await expect.element(page.getByRole('table', { name: '2 changes' })).toBeVisible()
    const rows = page
      .getByRole('row')
      .elements()
      .map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
    expect(rows).toEqual([
      'Player field Current squad to Import file Keep',
      'Current ability 5 FT 4.5 FT ↓ lower than now Keep 5 FT',
      'Hierarchy Influential Highly influential Keep Influential',
    ])
    await page.getByRole('button', { name: 'Keep Influential' }).click()
    expect(onkeep).toHaveBeenCalledWith(hierarchy)
  })

  it('says what is kept, with Undo', async () => {
    const onundo = vi.fn()
    await render(Changes, {
      diff: [ca],
      kept: [hierarchy],
      currency: 'GBP',
      onkeep: vi.fn(),
      onundo,
    })

    await expect.element(page.getByText('2 changes')).toBeVisible()
    await expect.element(page.getByText(/Keeping Influential ·/)).toBeVisible()
    await page.getByRole('button', { name: 'Undo keeping Hierarchy' }).click()
    expect(onundo).toHaveBeenCalledWith(hierarchy)
  })
})
