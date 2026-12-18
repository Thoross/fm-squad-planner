// The Registration screen and the registration counter in it (ADR 0024 §1), in
// Chromium over the one active save and a scripted store, so edits go through
// the real queue.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { Player, Season } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import RegistrationRow from '#lib/registration/RegistrationRow.svelte'
import RegistrationSettings from '#lib/registration/RegistrationSettings.svelte'
import { acknowledgeWrites, loadFixture, settleWrites, shared } from '#specs/utils/mocks.ts'
import { registrationSave } from './testing/club'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const { mockActiveSave } = await import('#specs/utils/mocks.ts')
  const { registrationSave } = await import('./testing/club')
  return mockActiveSave(importOriginal, registrationSave())
})

const { store } = shared
const fixture = registrationSave()

/** Every write stored so far in this test. */
let stored: unknown[] = []

/** Store every batch sent so far, as the local store would. */
function storeSent(): void {
  acknowledgeWrites(store, (batch) => stored.push(...batch.writes))
}

/** Put the loaded save back as the fixture has it. */
async function reset(): Promise<void> {
  stored = []
  await activeSave.boot()
  await activeSave.settled()
  loadFixture(activeSave, structuredClone(fixture))
}

beforeEach(reset)
afterEach(() => settleWrites(activeSave, store, (batch) => stored.push(...batch.writes)))

const seasonRow = (label: string): Season =>
  activeSave.current!.document.seasons.find((s) => s.label === label)!
const playerRow = (name: string): Player =>
  activeSave.current!.document.players.find((p) => p.name === name)!

const limit = (name: string) => page.getByRole('spinbutton', { name, exact: true })
const toggle = (name: string) => page.getByRole('checkbox', { name })
const list = (name: RegExp) => page.getByRole('list', { name })
const items = (name: RegExp) =>
  list(name)
    .getByRole('listitem')
    .elements()
    .map((li) => li.textContent!.replace(/\s+/g, ' ').trim())

/** The words beside a limit's input, which the input is described by; its marker is hidden from them. */
const countBeside = (name: string) => {
  const ids = limit(name).element().getAttribute('aria-describedby')
  const count = ids === null ? null : document.getElementById(ids.split(' ').at(-1)!)
  if (!count) {
    return null
  }
  const words = count.cloneNode(true) as HTMLElement
  words.querySelectorAll('[aria-hidden="true"]').forEach((marker) => marker.remove())
  return words.textContent!.trim()
}

/** Type into a number input after clearing it. */
async function enter(name: string, text: string): Promise<void> {
  await userEvent.clear(limit(name))
  if (text !== '') {
    await userEvent.type(limit(name), text)
  }
}

describe('on the active season', () => {
  it('starts on the active season, with every field as stored', async () => {
    await render(RegistrationSettings)

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Registration')
    await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2027/28')
    expect(page.getByText(/a past season/).query()).toBeNull()
    await expect.element(limit('Squad maximum')).toHaveValue(5)
    await expect.element(limit('Homegrown in nation')).toHaveValue(null)
    await expect.element(toggle('Under-21s count')).not.toBeChecked()
    await expect.element(toggle('Under-18s count')).toBeChecked()
    // League and wage budget stay in save settings.
    expect(page.getByRole('textbox', { name: 'League' }).query()).toBeNull()
    expect(page.getByRole('spinbutton', { name: 'Wage budget' }).query()).toBeNull()
  })

  it('shows each limit’s live count and status beside its input', async () => {
    await render(RegistrationSettings)

    await expect.element(limit('Squad maximum')).toBeVisible()
    expect(countBeside('Squad maximum')).toBe('4 counted · ok')
    expect(countBeside('Foreign players')).toBe('1 counted, 1 unknown · maybe')
    expect(countBeside('Homegrown at club')).toBe('1 qualify · under')
    expect(countBeside('Homegrown in nation')).toBe('1 qualify')
    expect(countBeside('Loaned in')).toBe('0 counted')
    expect(countBeside('Loaned out')).toBe('1 counted · at the limit')
  })

  it('names who each toggle exempts', async () => {
    await render(RegistrationSettings)

    await expect
      .element(toggle('Under-21s count'))
      .toHaveAccessibleDescription('exempts 2: Liam Croft, Theo Blake')
    await expect.element(toggle('Under-18s count')).not.toHaveAccessibleDescription()
  })

  it('recounts as a limit is edited, saving each change', async () => {
    await render(RegistrationSettings)

    await enter('Squad maximum', '3')
    await expect.poll(() => countBeside('Squad maximum')).toBe('4 counted · over')
    expect(seasonRow('2027/28').squad_max).toBe(3)
    await vi.waitFor(() => {
      storeSent()
      expect(stored.at(-1)).toEqual(
        expect.objectContaining({
          op: 'update',
          entity: 'season',
          row: expect.objectContaining({ squad_max: 3 }),
        }),
      )
    })

    await enter('Squad maximum', '')
    await expect.poll(() => countBeside('Squad maximum')).toBe('4 counted')
    expect(seasonRow('2027/28').squad_max).toBeNull()
  })

  it('refuses a limit that is not a whole number, and clears the error on a good one', async () => {
    await render(RegistrationSettings)

    await enter('Squad maximum', '2.5')
    await expect.element(page.getByText('Needs a whole number.')).toBeVisible()
    await expect.element(limit('Squad maximum')).toHaveAttribute('aria-invalid', 'true')
    // Each keystroke is a change: the 2 was saved before the 2.5 was refused.
    expect(seasonRow('2027/28').squad_max).toBe(2)

    await enter('Squad maximum', '6')
    expect(page.getByText('Needs a whole number.').query()).toBeNull()
    expect(seasonRow('2027/28').squad_max).toBe(6)
  })

  it('shows no error for a change refused while the save reloads', async () => {
    await render(RegistrationSettings)
    await expect.element(limit('Squad maximum')).toBeVisible()

    activeSave.reloading = true
    await enter('Squad maximum', '2.5')
    activeSave.reloading = false

    expect(page.getByText('Needs a whole number.').query()).toBeNull()
    expect(seasonRow('2027/28').squad_max).toBe(5)
  })

  it('recounts as a toggle changes', async () => {
    await render(RegistrationSettings)

    await userEvent.click(toggle('Under-21s count'))
    await expect.element(toggle('Under-21s count')).toBeChecked()
    await expect.element(toggle('Under-21s count')).not.toHaveAccessibleDescription()
    expect(seasonRow('2027/28').counts_u21).toBe(true)

    await userEvent.click(toggle('Under-18s count'))
    await expect
      .element(toggle('Under-18s count'))
      .toHaveAccessibleDescription('exempts 1: Theo Blake')
    await userEvent.click(toggle('Amateur contracts count'))
    await expect
      .element(toggle('Amateur contracts count'))
      .toHaveAccessibleDescription('exempts nobody')
    expect(seasonRow('2027/28')).toMatchObject({
      counts_u18: false,
      counts_amateur_contract: false,
    })
  })
})

describe('the Registered and Exempt lists', () => {
  it('list the registered squad and each exempt player’s reasons', async () => {
    await render(RegistrationSettings)

    await expect.element(page.getByRole('heading', { name: 'Registered (4)' })).toBeVisible()
    await expect.element(page.getByRole('heading', { name: 'Exempt (2)' })).toBeVisible()
    expect(items(/^Registered/)).toEqual([
      'Alan Able F',
      'Bob Baker',
      expect.stringMatching(/^Cara Unknown age\? ?Yes ?No ?Unknown$/),
      // Loaned out, and counted while loaned-out players count.
      'Dan Out Loaned out',
    ])
    expect(items(/^Exempt/)).toEqual(['Liam Croft: Under 21', 'Theo Blake: Under 21'])
  })

  it('answers an unknown foreign status in place with radios, which stay to show it', async () => {
    await render(RegistrationSettings)
    const cara = page.getByRole('radiogroup', { name: 'Cara Unknown counts as foreign' })
    const radio = (name: string) => cara.getByRole('radio', { name, exact: true })

    await expect.element(radio('Unknown')).toBeChecked()
    // Liam is unknown too, but exempt: he takes no foreign place to answer.
    expect(page.getByRole('radiogroup', { name: /Liam Croft/ }).query()).toBeNull()
    // Alan was answered before the screen opened, so he shows his tag, not radios.
    expect(page.getByRole('radiogroup', { name: /Alan Able/ }).query()).toBeNull()

    await userEvent.click(radio('Yes'))
    expect(playerRow('Cara Unknown').counts_as_foreign).toBe(true)
    expect(countBeside('Foreign players')).toBe('2 counted · over')
    // The group stays, showing the answer, and keeps focus.
    await expect.element(radio('Yes')).toBeChecked()
    await expect.element(radio('Yes')).toHaveFocus()

    // Arrow keys answer as they move, back to unknown included.
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(radio('No')).toBeChecked()
    expect(playerRow('Cara Unknown').counts_as_foreign).toBe(false)
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(radio('Unknown')).toBeChecked()
    expect(playerRow('Cara Unknown').counts_as_foreign).toBeNull()
  })
})

describe('the season picker', () => {
  it('views a past season’s limits and toggles with no counts, still editable', async () => {
    await render(RegistrationSettings)
    const picker = page.getByRole('combobox', { name: 'Season' })
    const url = location.href

    await userEvent.click(picker)
    await expect.element(page.getByRole('option')).toHaveLength(2)
    await userEvent.keyboard('2026{Enter}')

    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    await expect
      .element(page.getByText('Its rules stay editable. Counts show for the active season only.'))
      .toBeVisible()
    await expect.element(limit('Squad maximum')).toHaveValue(25)
    await expect.element(toggle('Under-21s count')).toBeChecked()
    expect(limit('Squad maximum').element().getAttribute('aria-describedby')).toBeNull()
    expect(toggle('Under-21s count').element().getAttribute('aria-describedby')).toBeNull()
    expect(list(/^Registered/).query()).toBeNull()
    expect(list(/^Exempt/).query()).toBeNull()
    // Picking is not an edit, and the URL doesn't carry it.
    expect(store.sent).toHaveLength(0)
    expect(location.href).toBe(url)

    await enter('Squad maximum', '24')
    expect(seasonRow('2026/27').squad_max).toBe(24)
    expect(seasonRow('2027/28').squad_max).toBe(5)
  })

  it('starts on the active season again once the screen is left', async () => {
    const first = await render(RegistrationSettings)
    await userEvent.click(page.getByRole('combobox', { name: 'Season' }))
    await userEvent.keyboard('2026{Enter}')
    await expect.element(page.getByText(/a past season/)).toBeVisible()

    await first.unmount()
    await render(RegistrationSettings)

    await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2027/28')
    expect(page.getByText(/a past season/).query()).toBeNull()
  })

  it('is where the registration row leads, and goes back to the active season when it is followed', async () => {
    await render(RegistrationSettings)
    await render(RegistrationRow, { registration: activeSave.registration, pathname: '/squad' })
    await userEvent.click(page.getByRole('combobox', { name: 'Season' }))
    await userEvent.keyboard('2026{Enter}')
    await expect.element(page.getByText(/a past season/)).toBeVisible()

    const row = page.getByRole('link', { name: 'Review registration' })
    await expect.element(row).toHaveAttribute('href', '/registration')
    // Stay on the test page: only the row's own reaction is under test.
    const stay = (event: Event) => event.preventDefault()
    document.addEventListener('click', stay, { capture: true })
    await userEvent.click(row)
    document.removeEventListener('click', stay, { capture: true })

    await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2027/28')
    expect(page.getByText(/a past season/).query()).toBeNull()
  })

  it('shows nothing while the club has no active season', async () => {
    const club = activeSave.current!.document.clubs[0]!
    club.active_season_id = null
    await render(RegistrationSettings)

    await expect.poll(() => document.body.textContent).not.toContain('Registration')
  })
})
