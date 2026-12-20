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
  it('draws the lines in a table named by its caption, ratings as stars and text, matches bold', async () => {
    const same = { label: 'Same player', decisions: [] }
    const neither = { label: 'Neither: add as a new player', decisions: [] }
    const cells = (ca: 'first_team' | 'youth', same: boolean) => [
      { text: '24', same },
      { text: 'ENG', same },
      { text: 'D (C)', same },
      {
        text: ca === 'youth' ? '3 Y' : '3 FT',
        same,
        rating: { kind: 'current_ability' as const, stars: 3, scale: ca },
      },
      { text: '3–4', same: false },
      { text: '31/5/2027', same },
    ]
    const comparison: ComparisonData = {
      caption: 'Is this the same player?',
      lines: [
        { label: 'This row', cells: cells('first_team', false), struck: false, answers: [] },
        { label: 'Ann Able', cells: cells('first_team', true), struck: false, answers: [same] },
        {
          label: 'Ann Able, your choice (deleted)',
          cells: cells('youth', false),
          struck: true,
          answers: [],
        },
      ],
      answers: [neither],
    }
    const onanswer = vi.fn()
    await render(Comparison, { comparison, onanswer })

    const table = page.getByRole('table', { name: 'Is this the same player?' })
    await expect.element(table).toBeVisible()
    expect(
      table
        .getByRole('columnheader')
        .elements()
        .map((h) => h.textContent?.trim()),
    ).toEqual(['Age', 'Nation', 'Positions', 'Current ability', 'Potential', 'Contract expires'])

    const [file, ann, gone] = table.getByRole('row').elements().slice(1)
    expect(file!.dataset.state).toBe('selected')
    expect(gone!.classList.contains('struck')).toBe(true)
    expect([...ann!.querySelectorAll('td.font-bold')].map((td) => td.textContent?.trim())).toEqual([
      '24',
      'ENG',
      'D (C)',
      '3 FT',
      '31/5/2027',
    ])
    // The stars are hidden; the text form is what is read.
    const ca = ann!.querySelectorAll('td')[3]!
    expect(ca.querySelector('[aria-hidden="true"] svg, [aria-hidden="true"] *')).not.toBeNull()
    await expect.element(page.getByText('Bold values match the row from the file.')).toBeVisible()

    await page.getByRole('button', { name: 'Same player' }).click()
    await page.getByRole('button', { name: 'Neither: add as a new player' }).click()
    expect(onanswer.mock.calls).toEqual([[same], [neither]])
  })
})
