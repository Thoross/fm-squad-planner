// The create form's rows at desktop width (FE17). Apart from
// CreatePlayerForm.svelte.spec.ts, whose tests run at the default phone width.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import Harness, { type FormEvents } from './testing/FormHarness.svelte'
import { named } from './testing/named.ts'

const top = (element: Element) => element.getBoundingClientRect().top
const label = (text: string) =>
  [...document.querySelectorAll('label, span')].find((l) => l.textContent!.trim() === text)!
// A select's input sits in a bordered box: the box is what lines up.
const selectFrame = (name: string) => named('combobox', name).element().parentElement!

afterEach(() => {})

async function setUp() {
  await page.viewport(1280, 800)
  const events: FormEvents = { saved: [], backs: 0, escapesPast: 0, result: { ok: true } }
  await render(Harness, { props: { events } })
}

it('lines Nationality up with Name and Age', async () => {
  await setUp()

  expect(top(label('Nationality'))).toBe(top(label('Name')))
  expect(top(selectFrame('Nationality'))).toBe(top(named('textbox', 'Name').element()))
})

it('lines up the selects under Positions', async () => {
  await setUp()
  // Two bases bring up the Best position select, first in the row.
  for (const cell of ['DM, Defensive Midfield', 'ST, Striker']) {
    named('gridcell', cell).element().focus()
    await userEvent.keyboard(' ')
  }
  await expect.element(named('combobox', 'Best position')).toBeInTheDocument()

  const grid = named('grid', 'Positions').element().getBoundingClientRect()
  expect(top(label('Best position'))).toBeGreaterThan(grid.bottom)
  expect(top(label('Best position'))).toBe(top(label('Best role')))
  expect(top(selectFrame('Best position'))).toBe(top(selectFrame('Best role')))
  const height = (text: string) => label(text).getBoundingClientRect().height
  expect(height('Playing time')).toBe(height('Best role'))
})

it('shows the longest role and playing time in full in the 5xl dialog (FE18)', async () => {
  // The 5xl dialog's content width: 64rem less its 2rem padding each side.
  document.body.style.width = '960px'
  await setUp()
  named('gridcell', 'DC, Centre-Back').element().focus()
  await userEvent.keyboard(' ')

  const pick = async (select: string, option: string) => {
    await userEvent.click(named('combobox', select))
    await userEvent.keyboard(option)
    await userEvent.keyboard('{Enter}')
    const input = named('combobox', select).element() as HTMLInputElement
    await expect.element(input).toHaveValue(option)
    input.blur()
    expect(input.scrollWidth).toBeLessThanOrEqual(input.clientWidth)
  }
  await pick('Best role', 'Ball-Playing Centre-Back')
  await pick('Playing time', 'Surplus to Requirements')
})
