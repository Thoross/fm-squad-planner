import { page, userEvent } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import RegistrationRow from '#lib/registration/RegistrationRow.svelte'
import type { LimitCount, Registration } from '#lib/registration/registration.ts'

const unset: LimitCount = { limit: null, count: 0, unknown: 0, status: 'unset' }

/** The prototype's club: a foreign maybe, a broken homegrown minimum. */
const counted: Registration = {
  squad: { limit: 25, count: 21, unknown: 0, status: 'ok' },
  foreign: { limit: 4, count: 3, unknown: 2, status: 'maybe' },
  homegrown_club: { limit: 4, count: 2, unknown: 0, status: 'under' },
  homegrown_nation: unset,
  loaned_in: unset,
  loaned_out: unset,
  registered: [],
  exempt: [],
  unknown_age_counted: [],
}

const row = () => page.getByRole('link', { name: /^Registration/ })
const box = (label: string) => page.getByTestId(`registration-box-${label}`)

describe('the registration row', () => {
  it('is one link to season settings, named by every box', async () => {
    render(RegistrationRow, { registration: counted })

    await expect.element(row()).toHaveAttribute('href', '/settings#season-settings')
    await expect
      .element(row())
      .toHaveAccessibleName(
        'Registration, opens season settings: Squad 21 of 25, ok; ' +
          'Foreign 3 and 2 unknown of 4, maybe; HG club 2, at least 4, under',
      )
    expect(page.getByRole('link').elements()).toHaveLength(1)
  })

  it('shows each box’s short name over its count and marker, in text', async () => {
    render(RegistrationRow, { registration: counted })

    await expect.element(box('squad')).toHaveTextContent('Squad 21/25 ✓')
    await expect.element(box('foreign')).toHaveTextContent('Foreign 3+2?/4 ?')
    await expect.element(box('homegrown_club')).toHaveTextContent('HG club 2/4 ✕')
    expect(box('homegrown_nation').query()).toBeNull()
  })

  it('shows a Squad box with no limit as its bare count, with no marker', async () => {
    render(RegistrationRow, {
      registration: {
        ...counted,
        squad: { ...unset, count: 21 },
        foreign: unset,
        homegrown_club: unset,
      },
    })

    await expect.element(box('squad')).toHaveTextContent('Squad 21')
    expect(box('squad').element().textContent).not.toMatch(/[✓?✕]/)
  })

  it('dashes a maybe and draws a broken limit red', async () => {
    render(RegistrationRow, { registration: counted })

    const style = (label: string) => getComputedStyle(box(label).element())
    expect(style('foreign').borderTopStyle).toBe('dashed')
    expect(style('squad').borderTopStyle).toBe('solid')
    expect(box('homegrown_club').element()).toHaveAttribute('data-status', 'under')
    expect(style('homegrown_club').color).not.toBe(style('squad').color)
    expect(style('homegrown_club').borderTopColor).not.toBe(style('squad').borderTopColor)
  })

  it('takes one Tab stop', async () => {
    render(RegistrationRow, { registration: counted })
    const button = (text: string) => {
      const b = document.createElement('button')
      b.textContent = text
      return b
    }
    const before = button('Before')
    const after = button('After')
    document.body.prepend(before)
    document.body.append(after)

    before.focus()
    await userEvent.tab()
    expect(document.activeElement).toBe(row().element())
    await userEvent.tab()
    expect(document.activeElement).toBe(after)
    before.remove()
    after.remove()
  })

  it('is not there with no active season to measure', async () => {
    render(RegistrationRow, { registration: null })

    expect(page.getByRole('link').query()).toBeNull()
  })
})
