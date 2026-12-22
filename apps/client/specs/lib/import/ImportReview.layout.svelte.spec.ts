// The review list's columns at desktop and phone widths (FE20). Apart from
// ImportReview.svelte.spec.ts, whose tests run at the default phone width.
import { page } from 'vite-plus/test/browser'
import { afterEach, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import ImportReview from '#lib/import/ImportReview.svelte'
import { fileRows, raw } from './testing/club'
import { loaded } from '#specs/fixtures/loaded.ts'
import { squad } from '#specs/fixtures/squad.ts'

const was = [window.innerWidth, window.innerHeight] as const
afterEach(async () => {
  document.body.style.padding = ''
  await page.viewport(...was)
})

/** Where an element's contents are drawn, even when they spill out of it. */
function drawn(element: Element): DOMRect {
  const range = document.createRange()
  range.selectNodeContents(element)
  return range.getBoundingClientRect()
}

it.each([1400, 390, 320])('keeps the list’s columns apart and headed at %ipx', async (width) => {
  await page.viewport(width, 900)
  // The app's screens keep this much clear of the edge.
  document.body.style.padding = '16px'
  await render(ImportReview, {
    file: {
      name: 'f.csv',
      rows: fileRows(
        raw('Alan Abel'),
        raw('Solo Guy'),
        raw('Maximilian Featherstonehaugh'),
        raw('Broken', { age: -3 }),
        raw('Left Out'),
      ),
    },
    save: loaded(squad()),
    oncommitted: vi.fn(),
    onstartagain: vi.fn(),
  })
  await page.getByRole('option', { name: /Left Out/ }).click()
  await page.getByRole('checkbox', { name: 'Import this row' }).click()

  const rows = [...document.querySelectorAll('.option')]
  expect(rows.map((r) => r.querySelector('.badge')!.textContent!.trim())).toEqual([
    '! check match',
    'unchanged',
    'add',
    '! won’t import',
    'not imported',
  ])

  const [ability, status] = [...document.querySelectorAll('.list-head span')].slice(-2).map(drawn)
  for (const row of rows) {
    const name = drawn(row.querySelector('.name')!)
    const stars = row.querySelector('.stars')?.getBoundingClientRect()
    const badge = row.querySelector('.badge')!.getBoundingClientRect()
    // A rejected row has no stars: its name still stops where they would start.
    expect(name.right).toBeLessThanOrEqual(ability.left)
    expect(badge.left).toBeGreaterThanOrEqual(status.left)
    if (stars !== undefined) {
      expect(stars.left).toBeCloseTo(ability.left, 0)
      expect(stars.right).toBeLessThanOrEqual(status.left)
    }
  }
})

it('keeps the headings over their columns when a scrollbar narrows the rows', async () => {
  await page.viewport(1400, 900)
  // Tests hide scrollbars, but a styled one still sizes the gutter, as on Windows.
  const style = document.createElement('style')
  style.textContent = '::-webkit-scrollbar { width: 15px }'
  document.head.append(style)
  onTestFinished(() => style.remove())
  await render(ImportReview, {
    file: { name: 'f.csv', rows: fileRows(...Array.from({ length: 40 }, (_, i) => raw(`P${i}`))) },
    save: loaded(squad()),
    oncommitted: vi.fn(),
    onstartagain: vi.fn(),
  })

  const list = document.querySelector<HTMLElement>('.list')!
  expect(list.offsetWidth - list.clientWidth).toBeGreaterThanOrEqual(15)
  const ability = drawn(document.querySelectorAll('.list-head span')[3]!)
  expect(document.querySelector('.stars')!.getBoundingClientRect().left).toBeCloseTo(
    ability.left,
    0,
  )
})

it('leaves the names their room when the browser’s text is enlarged', async () => {
  await page.viewport(320, 900)
  document.body.style.padding = '16px'
  onTestFinished(() => {
    document.documentElement.style.fontSize = ''
  })
  await render(ImportReview, {
    file: { name: 'f.csv', rows: fileRows(raw('Alan Abel')) },
    save: loaded(squad()),
    oncommitted: vi.fn(),
    onstartagain: vi.fn(),
  })

  const list = document.querySelector('.list')!
  const name = document.querySelector('.name')!
  // Its width in px depends on the platform's scrollbar, so compare it with itself.
  const usual = name.clientWidth
  document.documentElement.style.fontSize = '24px'
  expect(name.clientWidth).toBe(usual)
  expect(list.scrollWidth).toBe(list.clientWidth)
})
