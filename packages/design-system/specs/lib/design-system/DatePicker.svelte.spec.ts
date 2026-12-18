// The date picker: a labelled button over an ISO date that opens a calendar.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import Harness from './testing/DatePickerHarness.svelte'
import '../../../src/styles.css'

const trigger = () => page.getByLabelText('When', { exact: true })
const bound = () => page.getByRole('status')
const calendar = () => page.getByRole('grid')
// A day button's name is its full date, as in "Tuesday 1 July 2025".
const day = (date: string) => page.getByRole('button', { name: new RegExp(`(^|\\s)${date}$`) })

describe('the date picker', () => {
  it('shows the date as FM writes it, labelled and described', async () => {
    await render(Harness)

    await expect.element(trigger()).toHaveTextContent('1/7/2025')
    expect(getComputedStyle(trigger().element()).fontFamily).toMatch(/^"?National Park/)
    await expect.element(trigger()).toHaveAccessibleName('When')
    await expect.element(trigger()).toHaveAccessibleDescription('1/7/2025 A hint')
  })

  it('picks a day from the calendar and closes', async () => {
    await render(Harness)

    await trigger().click()
    await day('15 July 2025').click()

    await expect.element(bound()).toHaveTextContent('2025-07-15')
    await expect.element(trigger()).toHaveTextContent('15/7/2025')
    await expect.element(calendar()).not.toBeInTheDocument()
  })

  it('starts with no date when given none, and takes the one picked', async () => {
    await render(Harness, { props: { initial: null } })

    await expect.element(trigger()).toHaveTextContent('Pick a date')
    await trigger().click()
    await page
      .getByRole('button', { name: /(^|\s)15 / })
      .first()
      .click()

    await expect.poll(() => bound().element().textContent).toMatch(/^\d{4}-\d{2}-15$/)
  })

  it('keeps the date when the picked day is pressed again', async () => {
    await render(Harness)

    await trigger().click()
    await day('1 July 2025').click()

    await expect.element(bound()).toHaveTextContent('2025-07-01')
  })

  it('opens by keyboard', async () => {
    await render(Harness)

    ;(trigger().element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')

    await expect.element(calendar()).toBeVisible()
  })
})
