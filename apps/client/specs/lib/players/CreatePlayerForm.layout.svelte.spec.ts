// The create form's rows at desktop width (FE17). Apart from
// CreatePlayerForm.svelte.spec.ts, whose tests run at the default phone width.
import { page, userEvent } from 'vite-plus/test/browser'
import { expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import Harness, { type FormEvents } from './testing/FormHarness.svelte'
import { named } from './testing/named.ts'

const top = (element: Element) => element.getBoundingClientRect().top
const label = (text: string) =>
  [...document.querySelectorAll('label, span')].find((l) => l.textContent!.trim() === text)!
// A select's input sits in a bordered box: the box is what lines up.
const selectFrame = (name: string) => named('combobox', name).element().parentElement!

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

it('spaces the selects beside Positions as it does the inputs', async () => {
  await setUp()
  // Two bases bring up the Best position select, first in the column.
  for (const cell of ['DM, Defensive Midfield', 'ST, Striker']) {
    named('gridcell', cell).element().focus()
    await userEvent.keyboard(' ')
  }
  await expect.element(named('combobox', 'Best position')).toBeInTheDocument()

  expect(top(label('Best position'))).toBe(top(label('Positions')))
  const height = (text: string) => label(text).getBoundingClientRect().height
  expect(height('Playing time')).toBe(height('Best role'))
})
