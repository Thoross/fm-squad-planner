// The comparison component (ADR 0016 §2) in real Chromium: a table when there
// is something to compare, its caption alone when there isn't, and every
// answer handed back as it was given.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import Comparison from '#lib/import/Comparison.svelte'
import type { Comparison as ComparisonData } from '#lib/import/comparison.ts'

describe('the comparison', () => {
  it('says its caption alone when nobody is left to compare, and hands back each answer', async () => {
    const add = { label: 'Add them as a new player', decisions: [] }
    const keep = { label: 'Keep them deleted — don’t import this row', decisions: [] }
    const comparison: ComparisonData = {
      caption:
        'The player you chose has been deleted, and nobody else in your squad has this name.',
      lines: [],
      answers: [add, keep],
    }
    const onanswer = vi.fn()
    await render(Comparison, { comparison, onanswer })

    await expect.element(page.getByText(comparison.caption)).toBeVisible()
    expect(page.getByRole('table').elements()).toHaveLength(0)
    await page.getByRole('button', { name: 'Keep them deleted — don’t import this row' }).click()
    expect(onanswer).toHaveBeenCalledWith(keep)
  })
})
