// *Sign a player* on the squad screen, in Chromium over the one active save
// and a scripted store, so the signing goes through the real queue.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import SignPlayerDialog from '#lib/transfers/SignPlayerDialog.svelte'
import { named } from '../players/testing/named.ts'
import {
  expectCentreBackPrefill,
  expectSignedTarget,
  submitWithRatings,
} from './testing/sign-form.ts'
import { plannerSaveWithPlan, usePlannerSave } from './testing/planner-save.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('./testing/planner-save.ts')).mockPlannerSave(importOriginal),
)

const { store, load, doc } = usePlannerSave(activeSave)

const clubId = () => doc().clubs[0]!.id
const picker = () => named('combobox', 'Target to sign')

async function open(save: SaveBundle) {
  load(save)
  await render(SignPlayerDialog, { props: { clubId: clubId() } })
  return userEvent.click(named('button', 'Sign a player…'))
}

const planned = () =>
  plannerSaveWithPlan('2027/28', {
    targets: [
      { name: 'Low Target', priority: 'low' },
      { name: 'Marc Guéhi', position_group: 'Centre-Back', priority: 'high' },
      { position_group: 'Full-Back' },
      { name: 'Done Deal', signed_at: '2027-08-14' },
    ],
  })

describe('the picker', () => {
  it('lists the active season’s outstanding targets, by priority', async () => {
    await open(planned())

    await expect.element(picker()).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    const options = page
      .getByRole('option')
      .elements()
      .map((o) => o.textContent.replace(/\s+/g, ' ').trim())
    expect(options).toEqual(['Marc Guéhi Centre-Back', 'Full-Back', 'Low Target'])
  })

  it('says the season has no plan, leaving out other seasons’ targets', async () => {
    await open(plannerSaveWithPlan('2026/27', { targets: [{ name: 'Last Year' }] }))

    await expect
      .element(page.getByText(/There is no transfer plan for 2027\/28, so there is no buy list/))
      .toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Start one in the transfer plan' }))
      .toHaveAttribute('href', '/transfers')
    await expect.element(page.getByText(/or\s+use Add player/)).toBeVisible()
    expect(picker().query()).toBeNull()
  })

  it('says so when everyone on the buy list is signed', async () => {
    await open(
      plannerSaveWithPlan('2027/28', { targets: [{ name: 'Done', signed_at: '2027-08-14' }] }),
    )

    await expect
      .element(page.getByText(/Nobody is left to sign on the 2027\/28 buy list\./))
      .toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Add targets in the transfer plan' }))
      .toHaveAttribute('href', '/transfers')
    expect(picker().query()).toBeNull()
  })

  it('points to season settings while the club has no active season', async () => {
    const save = planned()
    save.clubs[0]!.active_season_id = null
    await open(save)

    await expect.element(page.getByText(/no active season, so there is no buy list/)).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Set one up in season settings' }))
      .toHaveAttribute('href', '/settings')
  })
})

describe('the form', () => {
  async function expectDraftAge(target: string, age: number | null) {
    await userEvent.keyboard(`${target}{Enter}`)
    await expect.element(named('spinbutton', 'Age')).toHaveValue(age)
  }

  async function openMarc() {
    await open(planned())
    await userEvent.keyboard('marc{Enter}')
  }

  it('opens on the chosen target in the sign entry', async () => {
    await openMarc()

    await expectCentreBackPrefill('Marc Guéhi')
  })

  it('puts the wage in the active season’s period', async () => {
    const save = planned()
    const season = save.seasons.find((s) => s.id === save.clubs[0]!.active_season_id)!
    season.wage_budget = 2600000
    season.wage_budget_period = 'per_annum'
    await open(save)
    await userEvent.keyboard('marc{Enter}')

    await expect.element(named('spinbutton', 'Wage (p/a)')).toBeVisible()
  })

  it('warns when the target’s name is already in the squad', async () => {
    await open(plannerSaveWithPlan('2027/28', { targets: [{ name: 'alan  able' }] }))
    await userEvent.keyboard('alan{Enter}')
    await expect.element(page.getByText(/^Alan Able \(24\) is already in the squad/)).toBeVisible()
  })

  it('opens a position-only target on Name, its two-sided position left to pick', async () => {
    await open(planned())

    await userEvent.keyboard('full-back{Enter}')

    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect
      .element(named('gridcell', 'DR, Full-Back'))
      .toHaveAttribute('aria-selected', 'false')
  })

  it('goes back to the picker on Esc, keeping a dirty draft for that target', async () => {
    await openMarc()
    await userEvent.keyboard('24{Escape}')

    await expect.element(picker()).toHaveFocus()
    await expect
      .element(page.getByText('Your draft for Marc Guéhi is kept. Choose it to carry on.'))
      .toBeVisible()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).not.toBeInTheDocument()

    await expectDraftAge('low', null)
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('status')).toHaveTextContent('')

    await expectDraftAge('marc', 24)

    // Undone back to the target as it opened, the draft is no longer kept.
    await userEvent.clear(page.getByRole('spinbutton', { name: 'Age' }))
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('status')).toHaveTextContent('')
    await expectDraftAge('marc', null)
  })

  it('drops a clean form on Esc, with nothing to say', async () => {
    await openMarc()
    await userEvent.keyboard('{Escape}')

    await expect.element(picker()).toHaveFocus()
    await expect.element(page.getByRole('status')).toHaveTextContent('')
  })

  it('makes the player, marks the target signed and closes', async () => {
    await openMarc()
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await submitWithRatings()

    await expectSignedTarget(doc, store, target.id, 'Marc Guéhi')
    const signed = doc().players.find((p) => p.name === 'Marc Guéhi')!
    expect(signed.contract_expiry).toBe(activeSave.activeSeason!.end_date)

    // A signed target is no longer offered.
    await userEvent.click(named('button', 'Sign a player…'))
    await userEvent.click(picker())
    await expect.element(page.getByRole('option', { name: /Marc Guéhi/ })).not.toBeInTheDocument()
  })

  it('keeps the form open on a refused save', async () => {
    await open(planned())

    await userEvent.keyboard('full-back{Enter}')
    await userEvent.keyboard('Ben White')
    await submitWithRatings()

    await expect
      .element(page.getByTestId('to-fix'))
      .toMatchTextContent('A player needs at least one position')
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(store.sent).toHaveLength(0)
  })

  it('drops a kept draft when the dialog closes', async () => {
    await openMarc()
    await userEvent.keyboard('24{Escape}')
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(named('button', 'Sign a player…'))
    await expect.element(page.getByRole('status')).toHaveTextContent('')
    await expectDraftAge('marc', null)
  })

  it('refuses a target signed while the form was open, and stays open', async () => {
    await openMarc()
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    activeSave.edit([
      { op: 'update', entity: 'transfer_plan_target', row: { ...target, signed_at: '2027-08-01' } },
    ])
    await submitWithRatings()

    await expect.element(page.getByText('This target is already signed.')).toBeVisible()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(doc().players.some((p) => p.name === 'Marc Guéhi')).toBe(false)
  })
})
