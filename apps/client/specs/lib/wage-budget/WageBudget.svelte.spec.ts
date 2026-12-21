// The wage bill against the season's budget, in Chromium over the one active
// save and a scripted store.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import WageBudget from '#lib/wage-budget/WageBudget.svelte'
import { loadFixture, settleWrites, shared } from '#specs/utils/mocks.ts'
import { wageSave } from './testing/club'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const { mockActiveSave } = await import('#specs/utils/mocks.ts')
  const { wageSave } = await import('./testing/club')
  return mockActiveSave(importOriginal, wageSave())
})

const { store } = shared
const fixture = wageSave()

beforeEach(async () => {
  // Desktop by default: the bill is a table from `sm` up, player cards below it.
  await page.viewport(1280, 800)
  await activeSave.boot()
  await activeSave.settled()
  loadFixture(activeSave, structuredClone(fixture))
})
afterEach(() => settleWrites(activeSave, store))

const figure = (name: string) => page.getByRole('definition').and(page.getByLabelText(name))
const loanedOut = () => page.getByRole('checkbox', { name: 'Include loaned-out players' })
const picker = () => page.getByRole('combobox', { name: 'Season' })
const meter = () => page.getByRole('progressbar', { name: 'Share of the wage budget used' })
const bill = () => page.getByRole('table', { name: 'Who the bill is made of' })
/** The bill's rows as their cells' text, header row first. */
const rowsText = () =>
  Array.from(bill().element().querySelectorAll('tr'), (tr) =>
    Array.from(tr.querySelectorAll('th, td'), (c) => c.textContent!.trim().replace(/\s+/g, ' ')),
  )

describe('on the active season', () => {
  it('writes every amount in the save’s currency', async () => {
    const save = structuredClone(fixture)
    save.save.display_currency = 'EUR'
    loadFixture(activeSave, save)
    await render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('€234,000 p/a')
    await expect.element(figure('Wage budget')).toHaveTextContent('€260,000 p/a')
    const [name, , wage] = rowsText()[1]!
    expect([name, wage]).toEqual(['Alan Able', '€104,000 p/a'])
  })

  it('says what the screen measures, with the season picker beside it', async () => {
    await render(WageBudget)

    await expect
      .element(page.getByText('Today’s wage bill against the season’s wage budget.'))
      .toBeVisible()
    await expect.element(picker()).toHaveValue('2027/28')
  })

  it('sums up the bill, normalised into the budget’s period, against the budget', async () => {
    await render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('£234,000 p/a')
    await expect.element(figure('Wage budget')).toHaveTextContent('£260,000 p/a')
    await expect.element(figure('Left in budget')).toHaveTextContent('£26,000 p/a')
    await expect.element(page.getByText('90% of the wage budget used')).toBeVisible()
    await expect.element(meter()).toHaveAttribute('aria-valuenow', '90')
    await expect.element(meter()).toHaveAttribute('data-tone', 'default')
  })

  it('shows an overspend in the destructive tone once the bill passes the budget', async () => {
    const season = activeSave.current!.document.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 200000
    await render(WageBudget)

    await expect.element(figure('Over budget')).toHaveTextContent('£34,000 p/a ✕')
    expect(figure('Left in budget').query()).toBeNull()
    const used = page.getByText('Over budget · 117% of the wage budget used')
    await expect.element(used).toBeVisible()
    await expect.element(used).toHaveClass(/text-destructive/)
    await expect.element(meter()).toHaveAttribute('data-tone', 'destructive')
    await expect.element(meter()).toHaveAttribute('aria-valuenow', '100')
  })

  it('names the players with no wage inside the summary', async () => {
    await render(WageBudget)

    await expect
      .element(page.getByText('1 player has no wage and adds nothing: Cara Amateur.'))
      .toBeVisible()
  })

  it('includes loaned-out players by default, and leaves them out with the toggle', async () => {
    await render(WageBudget)
    await expect.element(loanedOut()).toBeChecked()
    await expect
      .element(page.getByText('1 loaned out: Dan Out. Untick if the other club pays their wage.'))
      .toBeVisible()

    await userEvent.click(loanedOut())

    await expect.element(figure('Wage bill')).toHaveTextContent('£156,000 p/a')
    await expect.element(figure('Left in budget')).toHaveTextContent('£104,000 p/a')
    expect(rowsText().map((r) => r[0])).not.toContain('Dan Out Loaned out')
    // Toggling is a view, not an edit.
    expect(store.sent).toHaveLength(0)
  })

  it('counts no one beside the total when every player has a wage', async () => {
    const cara = activeSave.current!.document.players.find((p) => p.name === 'Cara Amateur')!
    cara.wage_amount = 0
    cara.wage_period = 'per_week'
    await render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('£234,000 p/a')
    expect(page.getByText(/no wage and add/).query()).toBeNull()
  })

  it('names every loaned-out player, and their wages, when there are several', async () => {
    const bob = activeSave.current!.document.players.find((p) => p.name === 'Bob Baker')!
    bob.ownership = 'loaned_out'
    await render(WageBudget)

    await expect
      .element(
        page.getByText(
          '2 loaned out: Bob Baker, Dan Out. Untick if the other club pays their wages.',
        ),
      )
      .toBeVisible()
  })

  it('says so when no player is loaned out', async () => {
    const dan = activeSave.current!.document.players.find((p) => p.name === 'Dan Out')!
    dan.ownership = 'owned'
    await render(WageBudget)

    await expect.element(page.getByText('No players are loaned out')).toBeVisible()
  })

  it('recomputes as a player’s wage changes', async () => {
    await render(WageBudget)
    await expect.element(figure('Wage bill')).toHaveTextContent('£234,000 p/a')

    const alan = activeSave.current!.document.players.find((p) => p.name === 'Alan Able')!
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...alan, wage_amount: 3000 } }])

    await expect.element(figure('Wage bill')).toHaveTextContent('£286,000 p/a')
  })

  it('shows the bill with nothing to measure it against while the season has no budget', async () => {
    const season = activeSave.current!.document.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = null
    season.wage_budget_period = null
    await render(WageBudget)

    await expect.element(figure('Wage bill')).toHaveTextContent('£4,500 p/w')
    await expect.element(page.getByText('No wage budget is set for 2027/28')).toBeVisible()
    await expect
      .element(page.getByText('Enter the figure FM shows in club finances.'))
      .toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Set one in season settings' }))
      .toHaveAttribute('href', '/settings')
    expect(meter().query()).toBeNull()
    expect(figure('Left in budget').query()).toBeNull()
  })

  it('says there is no bill, rather than 0, while nobody is in the squad', async () => {
    activeSave.current!.document.players = []
    await render(WageBudget)

    await expect
      .element(page.getByText('Nobody is in the squad yet, so there is no wage bill.'))
      .toBeVisible()
    expect(meter().query()).toBeNull()
    expect(loanedOut().query()).toBeNull()
    expect(bill().query()).toBeNull()
  })
})

describe('who the bill is made of', () => {
  it('lists the players highest wage first, with their share, and no wage last', async () => {
    await render(WageBudget)

    await expect.element(bill()).toBeVisible()
    await expect.element(page.getByText('4 players · highest wage first · per annum')).toBeVisible()
    const rows = rowsText()
    expect(rows[0]).toEqual(['Player', 'Positions', 'Wage', 'Share of the bill'])
    expect(rows.slice(1).map((r) => [r[0], r[2], r[3]])).toEqual([
      ['Alan Able', '£104,000 p/a', '44.4%'],
      ['Dan Out Loaned out', '£78,000 p/a', '33.3%'],
      ['Bob Baker', '£52,000 p/a', '22.2%'],
      ['Cara Amateur', 'No wage', 'None'],
    ])
  })

  it('counts a single player in the singular', async () => {
    const doc = activeSave.current!.document
    doc.players = doc.players.filter((p) => p.name === 'Alan Able')
    await render(WageBudget)

    await expect.element(page.getByText('1 player · highest wage first · per annum')).toBeVisible()
  })

  it('tags a player on the season’s sell list', async () => {
    const doc = activeSave.current!.document
    const season = doc.seasons.find((s) => s.label === '2027/28')!
    const bob = doc.players.find((p) => p.name === 'Bob Baker')!
    doc.transfer_plans.push({ id: crypto.randomUUID(), season_id: season.id, notes: null })
    doc.transfer_plan_sales.push({
      id: crypto.randomUUID(),
      plan_id: doc.transfer_plans.at(-1)!.id,
      player_id: bob.id,
      priority: 'medium',
      notes: null,
    })
    await render(WageBudget)

    await expect.element(bill()).toBeVisible()
    expect(rowsText().map((r) => r[0])).toContain('Bob Baker Sell list')
  })

  it('gives each player a share bar beside the percent', async () => {
    await render(WageBudget)

    await expect
      .element(page.getByRole('progressbar', { name: 'Alan Able’s share of the bill' }))
      .toHaveAttribute('aria-valuenow', String(Math.round((104000 / 234000) * 1000) / 10))
    expect(
      page.getByRole('progressbar', { name: 'Cara Amateur’s share of the bill' }).query(),
    ).toBeNull()
  })
})

it('lists the bill as player cards on a phone', async () => {
  await page.viewport(390, 844)
  await render(WageBudget)

  const cards = page.getByRole('listitem')
  await expect.element(cards.first()).toHaveTextContent('Alan Able £104,000 p/a 44.4%')
  await expect.element(cards.last()).toHaveTextContent('Cara Amateur No wage None')
  expect(bill().query()).toBeNull()
})

const seasonRow = (label: string) =>
  activeSave.current!.document.seasons.find((s) => s.label === label)!
const budgetBox = () => page.getByRole('spinbutton', { name: 'Wage budget', exact: true })
const periodBox = () => page.getByRole('combobox', { name: 'Budget period' })
/** Type a budget after clearing the box. */
async function enterBudget(text: string): Promise<void> {
  await userEvent.clear(budgetBox())
  if (text !== '') {
    await userEvent.type(budgetBox(), text)
  }
}

describe('setting the budget on the screen', () => {
  it('sets a budget where there was none, and measures the bill against it', async () => {
    const season = seasonRow('2027/28')
    season.wage_budget = null
    season.wage_budget_period = null
    await render(WageBudget)

    await userEvent.click(periodBox())
    await userEvent.keyboard('annum{Enter}')
    expect(seasonRow('2027/28').wage_budget_period).toBeNull()
    await enterBudget('300000')

    expect(seasonRow('2027/28')).toMatchObject({
      wage_budget: 300000,
      wage_budget_period: 'per_annum',
    })
    await expect.element(figure('Wage budget')).toHaveTextContent('£300,000 p/a')
    await expect.element(figure('Left in budget')).toHaveTextContent('£66,000 p/a')
    expect(page.getByText('No wage budget is set for 2027/28').query()).toBeNull()
  })

  it('edits the budget and its period, each as one change to the season', async () => {
    const edit = vi.spyOn(activeSave, 'edit')
    await render(WageBudget)
    await expect.element(budgetBox()).toHaveValue(260000)

    await userEvent.click(periodBox())
    await userEvent.keyboard('week{Enter}')
    expect(seasonRow('2027/28')).toMatchObject({
      wage_budget: 260000,
      wage_budget_period: 'per_week',
    })
    expect(edit).toHaveBeenCalledTimes(1)
    expect(edit.mock.calls[0]![0]).toEqual([
      { op: 'update', entity: 'season', row: expect.objectContaining({ label: '2027/28' }) },
    ])

    await enterBudget('')
    expect(seasonRow('2027/28')).toMatchObject({ wage_budget: null, wage_budget_period: null })
    edit.mockRestore()
  })

  it('shows a refused budget under the field and stores nothing for it', async () => {
    await render(WageBudget)

    await enterBudget('-5')
    await expect.element(page.getByText('Cannot be negative.')).toBeVisible()
    await expect.element(budgetBox()).toHaveAttribute('aria-invalid', 'true')
    // Clearing the box stored no budget; the refused -5 never lands.
    expect(seasonRow('2027/28').wage_budget).toBeNull()
  })

  it('edits a past season’s budget, leaving the active season’s alone', async () => {
    await render(WageBudget)
    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')
    await expect.element(budgetBox()).toHaveValue(4000)

    await enterBudget('4500')

    expect(seasonRow('2026/27').wage_budget).toBe(4500)
    expect(seasonRow('2027/28').wage_budget).toBe(260000)
    await expect.element(figure('Wage budget for 2026/27')).toHaveTextContent('£4,500 p/w')
  })
})

describe('the season picker', () => {
  it('reads a past season’s budget, marked as past, with no bill against it', async () => {
    await render(WageBudget)
    const url = location.href

    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')

    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    await expect
      .element(
        page.getByText('The wage bill is today’s squad, so a past season shows its budget alone.'),
      )
      .toBeVisible()
    await expect.element(figure('Wage budget for 2026/27')).toHaveTextContent('£4,000 p/w')
    expect(figure('Wage bill').query()).toBeNull()
    expect(loanedOut().query()).toBeNull()
    expect(bill().query()).toBeNull()
    expect(store.sent).toHaveLength(0)
    expect(location.href).toBe(url)
  })

  it('says a past season with no budget has none, and shows no figures', async () => {
    const past = activeSave.current!.document.seasons.find((s) => s.label === '2026/27')!
    past.wage_budget = null
    past.wage_budget_period = null
    await render(WageBudget)

    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')

    await expect.element(page.getByText('No wage budget is set for 2026/27')).toBeVisible()
    expect(page.getByRole('definition').query()).toBeNull()
  })

  it('starts on the active season again once the screen is left', async () => {
    const first = await render(WageBudget)
    await userEvent.click(picker())
    await userEvent.keyboard('2026{Enter}')
    await expect.element(page.getByText(/^Viewing 2026\/27/)).toBeVisible()

    await first.unmount()
    await render(WageBudget)

    await expect.element(picker()).toHaveValue('2027/28')
  })

  it('shows nothing while the club has no active season', async () => {
    activeSave.current!.document.clubs[0]!.active_season_id = null
    await render(WageBudget)

    await expect.poll(() => document.body.textContent).toContain('no active season')
    expect(picker().query()).toBeNull()
  })
})
