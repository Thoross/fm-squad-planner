// Season settings: the league and the wage budget (ADR 0024 §1), in
// Chromium over the one active save and a scripted store, so edits go through
// the real queue.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { Season } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import SeasonSettings from '#lib/registration/SeasonSettings.svelte'
import { loadFixture, settleWrites, shared } from '#specs/utils/mocks.ts'
import { expectListUnclipped } from '#specs/utils/combobox.ts'
import { addonsOf } from '#specs/utils/input-group.ts'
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

const limit = (name: string) => page.getByRole('spinbutton', { name, exact: true })
/** Type into a number input after clearing it. */
async function enter(name: string, text: string): Promise<void> {
  await userEvent.clear(limit(name))
  if (text !== '') {
    await userEvent.type(limit(name), text)
  }
}

describe('on the active season', () => {
  it('starts on the active season, with the league and budget as stored', async () => {
    await render(SeasonSettings)

    await expect.element(page.getByRole('combobox', { name: 'Season' })).toHaveValue('2027/28')
    await expect
      .element(page.getByRole('textbox', { name: 'League' }))
      .toHaveValue('Premier League')
    await expect.element(limit('Wage budget')).toHaveValue(null)
  })

  it('shows the save’s currency before the wage budget', async () => {
    activeSave.current!.document.save.display_currency = 'EUR'
    await render(SeasonSettings)

    expect(addonsOf(limit('Wage budget'))).toEqual(['€'])
  })

  it('leaves registration to its own screen', async () => {
    await render(SeasonSettings)

    await expect.element(page.getByRole('textbox', { name: 'League' })).toBeVisible()
    for (const gone of ['Registration limits', 'Who counts', 'Registered squad']) {
      expect(page.getByRole('heading', { name: gone }).query()).toBeNull()
    }
    expect(limit('Squad maximum').query()).toBeNull()
  })

  it('saves the league, and a cleared one as none', async () => {
    await render(SeasonSettings)
    const league = page.getByRole('textbox', { name: 'League' })

    await userEvent.clear(league)
    expect(seasonRow('2027/28').league_name).toBeNull()
    await userEvent.type(league, 'Championship')
    expect(seasonRow('2027/28').league_name).toBe('Championship')
  })

  it('saves the wage budget with its period, and clears both together', async () => {
    await render(SeasonSettings)
    const periodBox = page.getByRole('combobox', { name: 'Budget period' })

    // A period picked before any budget waits for one, and saves nothing.
    await userEvent.click(periodBox)
    await userEvent.keyboard('annum{Enter}')
    await expect.element(periodBox).toHaveValue('Per annum')
    expect(seasonRow('2027/28').wage_budget_period).toBeNull()

    await enter('Wage budget', '250000')
    expect(seasonRow('2027/28')).toMatchObject({
      wage_budget: 250000,
      wage_budget_period: 'per_annum',
    })

    await userEvent.click(periodBox)
    await userEvent.keyboard('week{Enter}')
    expect(seasonRow('2027/28').wage_budget_period).toBe('per_week')

    await enter('Wage budget', '')
    expect(seasonRow('2027/28')).toMatchObject({ wage_budget: null, wage_budget_period: null })
    await expect.element(periodBox).toHaveValue('Per week')
  })
})

describe('a refused change', () => {
  it('shows its message under the field, and clears it on a good one', async () => {
    await render(SeasonSettings)

    await enter('Wage budget', '-5')
    await expect.element(page.getByText('Cannot be negative.')).toBeVisible()
    await expect.element(limit('Wage budget')).toHaveAttribute('aria-invalid', 'true')
    expect(seasonRow('2027/28').wage_budget).toBeNull()

    await enter('Wage budget', '5000')
    expect(page.getByText('Cannot be negative.').query()).toBeNull()
    expect(seasonRow('2027/28').wage_budget).toBe(5000)
  })

  it('shows a refused league under its field', async () => {
    // No rule refuses a league today; a future one still reaches the user.
    const edit = vi.spyOn(activeSave, 'edit').mockReturnValue({
      ok: false,
      reason: 'invalid',
      rejections: [
        {
          entity: 'season',
          id: null,
          label: '2027/28',
          index: null,
          rule: 'shape',
          path: ['league_name'],
          message: 'Too long.',
        },
      ],
    })
    await render(SeasonSettings)

    await userEvent.type(page.getByRole('textbox', { name: 'League' }), 'x')
    await expect.element(page.getByText('Too long.')).toBeVisible()
    edit.mockRestore()
  })

  it('shows no message while the save reloads', async () => {
    await render(SeasonSettings)
    await expect.element(limit('Wage budget')).toBeVisible()

    activeSave.reloading = true
    await enter('Wage budget', '-5')
    activeSave.reloading = false

    expect(page.getByText('Cannot be negative.').query()).toBeNull()
    expect(seasonRow('2027/28').wage_budget).toBeNull()
  })
})

describe('the last select on the screen', () => {
  it('never clips its list', async () => {
    await render(SeasonSettings)

    await expectListUnclipped('Budget period', 40)
  })
})

describe('the season picker', () => {
  it('views a past season, still editable', async () => {
    await render(SeasonSettings)

    await userEvent.click(page.getByRole('combobox', { name: 'Season' }))
    await userEvent.keyboard('2026{Enter}')
    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    expect(store.sent).toHaveLength(0)

    const league = page.getByRole('textbox', { name: 'League' })
    await userEvent.clear(league)
    await userEvent.type(league, 'Championship')
    expect(seasonRow('2026/27').league_name).toBe('Championship')
    expect(seasonRow('2027/28').league_name).toBe('Premier League')
  })

  it('shows nothing while the club has no active season', async () => {
    const club = activeSave.current!.document.clubs[0]!
    club.active_season_id = null
    await render(SeasonSettings)

    await expect.poll(() => document.body.textContent).not.toContain('Season settings')
  })
})
