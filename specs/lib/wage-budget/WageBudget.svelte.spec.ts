// The wage bill against the season's budget, in Chromium over the one active
// save and a scripted store.
import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import WageBudget from '#lib/wage-budget/WageBudget.svelte'
import { appliedFor, type ScriptedStore } from '../save/testing/scripted-store'
import { wageSave } from './testing/club'

const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../save/testing/scripted-store')
  const { wageSave } = await import('./testing/club')
  const store = scriptedStore()
  shared.store = store
  const bundle = wageSave()
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve({ revision: 0, document: structuredClone(bundle) }),
  )
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
    }),
  }
})

const { store } = shared
const fixture = wageSave()

beforeEach(async () => {
  await activeSave.boot()
  await activeSave.settled()
  activeSave.current = { revision: 0, document: structuredClone(fixture) }
})
afterEach(() =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, 1))
    }
    expect(activeSave.saving).toBe('idle')
  }),
)

const figure = (name: string) => page.getByRole('definition').and(page.getByLabelText(name))
const loanedOut = () => page.getByRole('checkbox', { name: 'Include loaned-out players' })
const picker = () => page.getByRole('combobox', { name: 'Season' })

describe('on the active season', () => {
  it('shows the bill, normalised into the budget’s period, against the budget', async () => {
    render(WageBudget)

    await expect.element(picker()).toHaveValue('2027/28')
    await expect.element(figure('Wage bill')).toHaveTextContent('234,000 p/a')
    await expect.element(figure('Wage budget')).toHaveTextContent('260,000 p/a')
    await expect.element(page.getByText('26,000 p/a headroom')).toBeVisible()
  })

  it('counts the players with no wage beside the total', async () => {
    render(WageBudget)

    await expect.element(page.getByText('1 player has no wage and adds nothing')).toBeVisible()
    await expect.element(page.getByText('(Cara Amateur)')).toBeVisible()
  })

  it('includes loaned-out players by default, and leaves them out with the toggle', async () => {
    render(WageBudget)
    await expect.element(loanedOut()).toBeChecked()
    await expect.element(page.getByText('1 loaned out: Dan Out')).toBeVisible()

    await userEvent.click(loanedOut())

    await expect.element(figure('Wage bill')).toHaveTextContent('156,000 p/a')
    await expect.element(page.getByText('104,000 p/a headroom')).toBeVisible()
    // Toggling is a view, not an edit.
    expect(store.sent).toHaveLength(0)
  })

  it('counts no one beside the total when every player has a wage', async () => {
    const cara = activeSave.current!.document.players.find((p) => p.name === 'Cara Amateur')!
    cara.wage_amount = 0
    cara.wage_period = 'per_week'
    render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('234,000 p/a')
    expect(page.getByText(/no wage/).query()).toBeNull()
  })

  it('says so when no player is loaned out', async () => {
    const dan = activeSave.current!.document.players.find((p) => p.name === 'Dan Out')!
    dan.ownership = 'owned'
    render(WageBudget)

    await expect.element(page.getByText('No players are loaned out')).toBeVisible()
  })

  it('shows an overspend once the bill passes the budget', async () => {
    const season = activeSave.current!.document.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 200000
    render(WageBudget)

    const overspend = page.getByText('34,000 p/a over budget')
    await expect.element(overspend).toBeVisible()
    await expect.element(overspend).toHaveAttribute('data-status', 'over')
  })

  it('recomputes as a player’s wage changes', async () => {
    render(WageBudget)
    await expect.element(figure('Wage bill')).toHaveTextContent('234,000 p/a')

    const alan = activeSave.current!.document.players.find((p) => p.name === 'Alan Able')!
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...alan, wage_amount: 3000 } }])

    await expect.element(figure('Wage bill')).toHaveTextContent('286,000 p/a')
  })

  it('shows the bill with nothing to measure it against while the season has no budget', async () => {
    const season = activeSave.current!.document.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = null
    season.wage_budget_period = null
    render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('4,500 p/w')
    await expect.element(page.getByText('No wage budget is set for 2027/28.')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Set one in season settings' }))
      .toHaveAttribute('href', '/settings')
  })

  it('says there is no bill, rather than 0, while nobody is in the squad', async () => {
    activeSave.current!.document.players = []
    render(WageBudget)

    await expect
      .element(page.getByText('Nobody is in the squad yet, so there is no wage bill.'))
      .toBeVisible()
    expect(page.getByText(/headroom|over budget/).query()).toBeNull()
    expect(loanedOut().query()).toBeNull()
  })
})

describe('the season picker', () => {
  it('reads a past season’s budget, marked as past, with no bill against it', async () => {
    render(WageBudget)
    const url = location.href

    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')

    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    await expect.element(figure('Wage budget')).toHaveTextContent('4,000 p/w')
    expect(figure('Wage bill').query()).toBeNull()
    expect(loanedOut().query()).toBeNull()
    expect(store.sent).toHaveLength(0)
    expect(location.href).toBe(url)
  })

  it('starts on the active season again once the screen is left', async () => {
    const first = await render(WageBudget)
    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')
    await expect.element(page.getByText(/a past season/)).toBeVisible()

    await first.unmount()
    render(WageBudget)

    await expect.element(picker()).toHaveValue('2027/28')
  })

  it('shows nothing while the club has no active season', async () => {
    activeSave.current!.document.clubs[0]!.active_season_id = null
    render(WageBudget)

    await expect.poll(() => document.body.textContent).toContain('no active season')
    expect(picker().query()).toBeNull()
  })
})
