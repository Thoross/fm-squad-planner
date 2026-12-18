// The registration row: each limit a plain group named by its whole state, and
// a Season settings… link (or the label it is given) as the row's only control.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import RegistrationLimit from '#lib/design-system/RegistrationLimit.svelte'
import RegistrationRowHarness from './testing/RegistrationRowHarness.svelte'

const meter = () => document.querySelector<HTMLElement>('[data-slot="meter"]')

describe('the registration row', () => {
  it('has one control, the Season settings… link', async () => {
    const onSettings = vi.fn((event: MouseEvent) => event.preventDefault())
    await render(RegistrationRowHarness, { onSettings })

    const row = page.getByRole('group', { name: 'Registration' }).element()
    expect(row.querySelectorAll('a, button, [tabindex]')).toHaveLength(1)
    const link = page.getByRole('link', { name: 'Season settings…' })
    await expect.element(link).toHaveAttribute('href', '#season')
    await userEvent.click(link)
    expect(onSettings).toHaveBeenCalledOnce()
  })

  it('reads Season settings… by default, or the label it is given', async () => {
    const view = await render(RegistrationRowHarness)
    await expect
      .element(page.getByRole('link', { name: 'Season settings…', exact: true }))
      .toBeVisible()

    await view.rerender({ label: 'Review registration' })
    await expect
      .element(page.getByRole('link', { name: 'Review registration', exact: true }))
      .toHaveAttribute('href', '#season')
  })

  it('names a limit with no value by its count alone', async () => {
    await render(RegistrationRowHarness)

    await expect.element(page.getByRole('group', { name: 'Squad: 24.' })).toBeInTheDocument()
    await expect
      .element(page.getByRole('group', { name: 'Foreign: 10 of 17. 7 places free. Passes.' }))
      .toBeInTheDocument()
  })

  it('draws with no limits', async () => {
    await render(RegistrationRowHarness, { bare: true })

    await expect.element(page.getByRole('link', { name: 'Season settings…' })).toBeVisible()
  })
})

describe('a registration limit', () => {
  it('reads a broken minimum in words, in red, with an ✕', async () => {
    await render(RegistrationLimit, {
      name: 'HG club',
      count: 3,
      limit: 4,
      minimum: true,
      status: 'broken',
      hint: '1 short',
    })

    const card = page.getByRole('group', { name: 'HG club: 3 of 4 minimum. 1 short. Broken.' })
    expect(card.element().textContent).toContain('HG club · min')
    expect(card.element().textContent).toContain('✕')
    expect(meter()!.style.width).toBe('75%')
  })

  it('dashes a maybe and counts the unknown players', async () => {
    await render(RegistrationLimit, {
      name: 'Foreign',
      count: 16,
      unknown: 1,
      limit: 17,
      status: 'maybe',
      hint: '1 unknown',
    })

    const card = page.getByRole('group', {
      name: 'Foreign: 16 and 1 unknown of 17. 1 unknown. Maybe.',
    })
    expect(card.element().textContent).toContain('16+1?/17')
    expect(getComputedStyle(card.element()).borderStyle).toBe('dashed')
    expect(meter()!.style.width).toBe('100%')
  })

  it('colours a passing tick in the success colour', async () => {
    await render(RegistrationLimit, { name: 'Squad', count: 18, limit: 25, status: 'ok' })
    const tick = [...document.querySelectorAll('span')].find((s) => s.textContent === '✓')!
    expect(getComputedStyle(tick).color).toBe('rgb(46, 125, 50)')
  })

  it('fills the meter no further than full, and not at all for a limit of 0', async () => {
    const view = await render(RegistrationLimit, {
      name: 'Loan in',
      count: 5,
      limit: 4,
      status: 'ok',
    })
    expect(meter()!.style.width).toBe('100%')

    await view.rerender({ name: 'Loan in', count: 0, limit: 0, status: 'ok' })
    expect(meter()!.style.width).toBe('0%')
  })
})
