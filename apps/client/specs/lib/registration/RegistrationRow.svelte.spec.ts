import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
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

const link = () => page.getByRole('link', { name: 'Review registration' })

describe('the registration row', () => {
  it('names each limit as a group that reads its whole state', async () => {
    await render(RegistrationRow, { registration: counted })

    const row = page.getByRole('group', { name: 'Registration' })
    await expect
      .element(row.getByRole('group', { name: 'Squad: 21 of 25. 4 places free. Passes.' }))
      .toBeVisible()
    await expect
      .element(row.getByRole('group', { name: 'Foreign: 3 and 2 unknown of 4. 2 unknown. Maybe.' }))
      .toBeVisible()
    await expect
      .element(row.getByRole('group', { name: 'HG club: 2 of 4 minimum. 2 short. Broken.' }))
      .toBeVisible()
    expect(row.getByRole('group', { name: /^HG nation/ }).query()).toBeNull()
  })

  it('ends with Review registration on Squad, its only control, going to the Registration screen', async () => {
    await render(RegistrationRow, { registration: counted, pathname: '/squad' })

    await expect.element(link()).toHaveAttribute('href', '/registration')
    expect(page.getByRole('link').elements()).toHaveLength(1)
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })

  it('has no link on any other screen', async () => {
    for (const pathname of ['/', '/statistics', '/registration']) {
      const view = await render(RegistrationRow, { registration: counted, pathname })
      await expect.element(page.getByRole('group', { name: 'Registration' })).toBeVisible()
      expect(page.getByRole('link').query()).toBeNull()
      view.unmount()
    }
  })

  it('takes one Tab stop', async () => {
    await render(RegistrationRow, { registration: counted, pathname: '/squad' })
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
    expect(document.activeElement).toBe(link().element())
    await userEvent.tab()
    expect(document.activeElement).toBe(after)
    before.remove()
    after.remove()
  })

  it('is not there with no active season to measure', async () => {
    await render(RegistrationRow, { registration: null })

    expect(page.getByRole('link').query()).toBeNull()
  })
})
