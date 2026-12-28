// The transfer planner, in Chromium over the one active save and a scripted
// store, so every edit goes through the real queue.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { Batch } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import TransferPlanner from '#lib/transfers/TransferPlanner.svelte'
import { expectEmptyNameFocused, formColumns } from '#specs/lib/players/testing/player-form.ts'
import { named } from '../players/testing/named.ts'
import { addonsOf } from '#specs/utils/input-group.ts'
import {
  expectCentreBackPrefill,
  expectSignedTarget,
  submitWithRatings,
} from './testing/sign-form.ts'
import { plannerSave, withPlan } from './testing/plan'
import { usePlannerSave } from './testing/planner-save.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('./testing/planner-save.ts')).mockPlannerSave(importOriginal),
)

const { store, load, doc } = usePlannerSave(activeSave)

/** Every write the queue has sent so far, across batches. */
const writes = () => store.sent.flatMap((sent: { batch: Batch }) => sent.batch.writes)
const picker = () => named('combobox', 'Season')
const addSale = () => named('combobox', 'Add a player to sell')
const rowsOf = (heading: string) =>
  page
    .getByRole('table', { name: heading })
    .getByRole('row')
    .elements()
    .slice(1)
    .filter((row) => !row.hasAttribute('data-band'))
    .map((row) => row.textContent.replace(/\s+/g, ' ').trim())
/** The table's band rows, as they read. */
const bandsOf = (heading: string) =>
  page
    .getByRole('table', { name: heading })
    .getByRole('row')
    .elements()
    .filter((row) => row.hasAttribute('data-band'))
    .map((row) => row.textContent.replace(/\s+/g, ' ').trim())

/** The buy list's targets by their Target cells, top to bottom. */
const targetNames = () =>
  page
    .getByRole('textbox', { name: /^Name for/ })
    .elements()
    .map((input) => (input as HTMLInputElement).value)

/** Pick `text`'s first match in the select `name`. */
async function choose(name: string, text: string) {
  await userEvent.click(named('combobox', name))
  await userEvent.keyboard(`${text}{Enter}`)
}

describe('a season with no plan', () => {
  it('offers to start one, and nothing else', async () => {
    await render(TransferPlanner)

    await expect.element(page.getByText('No transfer plan for 2027/28')).toBeVisible()
    await expect.element(page.getByText('Nothing planned for 2027/28 yet.')).toBeVisible()
    await expect
      .element(
        page.getByText(
          'A plan holds a sell list of your players and a buy list of targets, each by priority. Pressing Sell on the squad screen starts one too.',
        ),
      )
      .toBeVisible()
    expect(page.getByRole('table').query()).toBeNull()
    expect(store.sent).toHaveLength(0)
  })

  it('starts an empty plan, which shows both tables in full', async () => {
    await render(TransferPlanner)

    await userEvent.click(named('button', 'Start a plan for 2027/28'))

    await expect.element(page.getByRole('table', { name: 'Sell' })).toBeVisible()
    await expect.element(page.getByText('Nobody is on the sell list.')).toBeVisible()
    await expect.element(addSale()).toBeVisible()
    await expect.element(page.getByRole('table', { name: 'Buy' })).toBeVisible()
    await expect.element(named('textbox', 'New target name')).toBeVisible()
    await expect.element(named('textbox', 'Plan notes')).toBeVisible()
    expect(writes()).toEqual([expect.objectContaining({ op: 'create', entity: 'transfer_plan' })])
  })

  it('says a past season’s plan can still be started', async () => {
    await render(TransferPlanner)

    await choose('Season', '2026')

    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    await expect.element(page.getByText('No transfer plan for 2026/27')).toBeVisible()
    await expect
      .element(page.getByText(/can still be started to record what happened/))
      .toBeVisible()
    await expect.element(named('button', 'Start a plan for 2026/27')).toBeVisible()
  })

  it('points to season settings while the club has no active season', async () => {
    doc().clubs[0]!.active_season_id = null
    await render(TransferPlanner)

    await expect
      .element(page.getByRole('link', { name: 'Set one up in season settings' }))
      .toHaveAttribute('href', '/settings')
    expect(picker().query()).toBeNull()
  })
})

describe('plan notes', () => {
  it('writes the notes as they are typed', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)

    await userEvent.type(named('textbox', 'Plan notes'), 'Sell before buying')

    await expect.poll(() => doc().transfer_plans[0]!.notes).toBe('Sell before buying')
    expect(writes()[0]).toMatchObject({ op: 'update', entity: 'transfer_plan' })
  })
})

describe('the sell list', () => {
  it('adds a player from the select at its foot, at Medium', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)

    await choose('Add a player to sell', 'Alan')

    await expect.element(named('combobox', 'Priority for Alan Able')).toHaveValue('Medium')
    expect(rowsOf('Sell')[0]).toContain('Alan Able')
    // His wage, read-only beside his name.
    expect(rowsOf('Sell')[0]).toContain('£2,000 p/w')
    await expect.element(addSale()).toHaveValue('')
    await userEvent.click(addSale())
    expect(page.getByRole('option', { name: 'Alan Able' }).query()).toBeNull()
    await expect.element(page.getByRole('option', { name: 'Bob Baker' })).toBeVisible()
    expect(writes()).toEqual([
      expect.objectContaining({ op: 'create', entity: 'transfer_plan_sale' }),
    ])
  })

  it('sorts by priority, then by when added, keeping focus on a moved row’s Priority', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        sales: [{ player: 'Alan Able' }, { player: 'Bob Baker' }],
      }),
    )
    await render(TransferPlanner)
    await expect
      .poll(() => rowsOf('Sell').map((r) => r.slice(0, 9)))
      .toEqual(['Alan Able', 'Bob Baker'])

    await choose('Priority for Bob Baker', 'High')

    await expect
      .poll(() => rowsOf('Sell').map((r) => r.slice(0, 9)))
      .toEqual(['Bob Baker', 'Alan Able'])
    await expect.element(named('combobox', 'Priority for Bob Baker')).toHaveFocus()
    await expect.element(named('combobox', 'Priority for Bob Baker')).toHaveValue('High')
  })

  it('reads a sold player’s positions, age and wage under their name', async () => {
    const save = withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] })
    const alan = save.players.find((p) => p.name === 'Alan Able')!
    save.player_positions = [{ player_id: alan.id, slot_code: 'DC' }]
    load(save)
    await render(TransferPlanner)

    await expect.poll(() => rowsOf('Sell')[0]).toContain('D (C) · 24 yrs · £2,000 p/w')
  })

  it('writes nothing when the same priority is picked again', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    await render(TransferPlanner)

    await choose('Priority for Alan Able', 'Medium')

    await expect.element(named('combobox', 'Priority for Alan Able')).toHaveValue('Medium')
    expect(store.sent).toHaveLength(0)
  })

  it('writes a sale’s notes, and removes it with ×', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    await render(TransferPlanner)

    await userEvent.type(named('textbox', 'Notes for Alan Able'), 'Offers over 2m')
    await expect.poll(() => doc().transfer_plan_sales[0]!.notes).toBe('Offers over 2m')

    await userEvent.click(named('button', 'Remove Alan Able'))

    await expect.element(page.getByText('Nobody is on the sell list.')).toBeVisible()
    expect(doc().transfer_plan_sales).toEqual([])
  })
  it('puts a removed sale back, notes and all, with Undo', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    await render(TransferPlanner)
    await userEvent.type(named('textbox', 'Notes for Alan Able'), 'Offers over 2m')
    await expect.poll(() => doc().transfer_plan_sales[0]?.notes).toBe('Offers over 2m')

    await userEvent.click(named('button', 'Remove Alan Able'))
    await expect.element(page.getByText('Removed Alan Able from the sell list.')).toBeVisible()
    await userEvent.click(named('button', 'Undo'))

    await expect.element(named('textbox', 'Notes for Alan Able')).toHaveValue('Offers over 2m')
    expect(doc().transfer_plan_sales).toHaveLength(1)
    expect(page.getByText('Removed Alan Able from the sell list.').query()).toBeNull()
  })

  it('puts nothing back on Undo once the removed player is picked again', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    await render(TransferPlanner)

    await userEvent.click(named('button', 'Remove Alan Able'))
    await expect.element(page.getByText('Removed Alan Able from the sell list.')).toBeVisible()
    await choose('Add a player to sell', 'Alan Able')
    await expect.element(named('textbox', 'Notes for Alan Able')).toBeVisible()
    await userEvent.click(named('button', 'Undo'))

    expect(page.getByText('Removed Alan Able from the sell list.').query()).toBeNull()
    expect(doc().transfer_plan_sales).toHaveLength(1)
  })
  it('still lists a player who has since moved to another club', async () => {
    const save = withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] })
    const other = { ...save.clubs[0]!, id: crypto.randomUUID(), name: 'Other FC' }
    load({
      ...save,
      clubs: [...save.clubs, other],
      players: save.players.map((p) => (p.name === 'Alan Able' ? { ...p, club_id: other.id } : p)),
    })
    await render(TransferPlanner)

    await expect.element(named('combobox', 'Priority for Alan Able')).toHaveValue('Medium')
  })
})

describe('the buy list', () => {
  it('adds a target from the blank row on Enter, and returns focus to its Target cell', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)
    const name = named('textbox', 'New target name')

    await userEvent.type(name, 'Ann Target{Enter}')

    await expect.element(named('textbox', 'Name for Ann Target')).toHaveValue('Ann Target')
    await expect.element(named('combobox', 'Priority for Ann Target')).toHaveValue('Medium')
    await expect.element(name).toHaveValue('')
    await expect.element(name).toHaveFocus()

    await userEvent.keyboard('Ben Target{Enter}')
    await expect.element(named('textbox', 'Name for Ben Target')).toBeVisible()
    expect(doc().transfer_plan_targets).toHaveLength(2)
  })

  it('adds a target that is only a position, shown by its group and role', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)

    await choose('New target position group', 'Centre-Back')
    await choose('New target role', 'Ball-Playing')
    await userEvent.keyboard('{Enter}')

    await expect
      .element(named('combobox', 'Priority for Centre-Back · Ball-Playing Centre-Back'))
      .toBeVisible()
    expect(doc().transfer_plan_targets).toEqual([
      expect.objectContaining({
        name: null,
        position_group: 'Centre-Back',
        in_possession_role: 'Ball-Playing Centre-Back',
      }),
    ])
  })

  it('adds nothing without a name or a group', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)

    await userEvent.type(named('textbox', 'New target name'), '   {Enter}')

    expect(doc().transfer_plan_targets).toEqual([])
    expect(store.sent).toHaveLength(0)
  })

  it('offers Role only once a group is chosen, and a new group clears a role it lacks', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        targets: [
          { name: 'Ann Target' },
          {
            name: 'Cy Back',
            position_group: 'Centre-Back',
            in_possession_role: 'Wide Centre-Back',
          },
        ],
      }),
    )
    await render(TransferPlanner)

    await expect.element(page.getByText('Pick a group first').first()).toBeVisible()
    expect(named('combobox', 'Role for Ann Target').query()).toBeNull()

    await choose('Position group for Cy Back', 'Full-Back')

    await expect.element(named('combobox', 'Role for Cy Back')).toHaveValue('')
    expect(doc().transfer_plan_targets[1]).toMatchObject({
      position_group: 'Full-Back',
      in_possession_role: null,
    })
  })

  it('refuses to clear the last of a target’s name and group', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Ann Target' }] }))
    await render(TransferPlanner)
    const name = named('textbox', 'Name for Ann Target')

    await userEvent.clear(name)

    await expect.element(name).toHaveAttribute('aria-invalid', 'true')
    await expect.element(page.getByText('A target needs a name or a position.')).toBeVisible()
    expect(doc().transfer_plan_targets[0]!.name).toBe('Ann Target')

    // Leaving the cell puts the stored name back; leaving it again changes nothing.
    await userEvent.tab()
    await expect.element(name).toHaveValue('Ann Target')
    expect(name.element()).not.toHaveAttribute('aria-invalid')
    await userEvent.click(name)
    await userEvent.tab()
    await expect.element(name).toHaveValue('Ann Target')
  })

  it('sorts targets by priority and keeps focus on a moved row’s Priority', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        targets: [{ name: 'Ann Target', priority: 'high' }, { name: 'Ben Target' }],
      }),
    )
    await render(TransferPlanner)

    await choose('Priority for Ben Target', 'High')

    // Both High now: Ann was added first.
    await expect.element(named('combobox', 'Priority for Ben Target')).toHaveValue('High')
    expect(targetNames()).toEqual(['Ann Target', 'Ben Target'])

    await choose('Priority for Ann Target', 'Low')

    await expect.poll(targetNames).toEqual(['Ben Target', 'Ann Target'])
    await expect.element(named('combobox', 'Priority for Ann Target')).toHaveFocus()
  })

  it('refuses to clear the group of a target with no name, saying why', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ position_group: 'Striker' }] }))
    await render(TransferPlanner)
    // The empty name cell reads as the target's position.
    await expect
      .element(named('textbox', 'Name for Striker'))
      .toHaveAttribute('placeholder', 'Striker')

    await userEvent.click(named('button', 'Clear Position group for Striker'))

    await expect.element(page.getByText('A target needs a name or a position.')).toBeVisible()
    expect(doc().transfer_plan_targets[0]!.position_group).toBe('Striker')
    expect(store.sent).toHaveLength(0)

    // Leaving the empty name cell clears the message.
    await userEvent.click(named('textbox', 'Name for Striker'))
    await userEvent.tab()
    expect(page.getByText('A target needs a name or a position.').query()).toBeNull()
    await expect.element(named('textbox', 'Name for Striker')).toHaveValue('')
  })

  it('sets and clears a target’s role, writes its notes, and removes it with ×', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        targets: [{ name: 'Cy Back', position_group: 'Centre-Back' }],
      }),
    )
    await render(TransferPlanner)

    await choose('Role for Cy Back', 'Wide')
    await expect
      .poll(() => doc().transfer_plan_targets[0]!.in_possession_role)
      .toBe('Wide Centre-Back')
    await userEvent.click(named('button', 'Clear Role for Cy Back'))
    await expect.poll(() => doc().transfer_plan_targets[0]!.in_possession_role).toBeNull()

    await userEvent.type(named('textbox', 'Notes for Cy Back'), 'Left-footed')
    await expect.poll(() => doc().transfer_plan_targets[0]!.notes).toBe('Left-footed')

    await userEvent.click(named('button', 'Remove Cy Back'))
    await expect.poll(() => doc().transfer_plan_targets).toEqual([])
  })

  it('clears the blank row’s role', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    await render(TransferPlanner)

    await choose('New target position group', 'Centre-Back')
    await choose('New target role', 'Wide')
    await userEvent.click(named('button', 'Clear New target role'))
    await userEvent.click(named('combobox', 'New target role'))
    await userEvent.keyboard('{Escape}{Enter}')

    await expect
      .poll(() => doc().transfer_plan_targets)
      .toEqual([
        expect.objectContaining({ position_group: 'Centre-Back', in_possession_role: null }),
      ])
  })

  it('puts a removed target back with Undo', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Ann Target' }] }))
    await render(TransferPlanner)

    await userEvent.click(named('button', 'Remove Ann Target'))
    await expect.element(page.getByText('Removed Ann Target from the buy list.')).toBeVisible()
    await userEvent.click(named('button', 'Undo'))

    await expect.element(named('textbox', 'Name for Ann Target')).toBeVisible()
    expect(page.getByText('Removed Ann Target from the buy list.').query()).toBeNull()
  })
})

describe('a target’s expected wage (client ADR 0030 §2)', () => {
  const wageOf = () => {
    const target = doc().transfer_plan_targets[0]!
    return [target.expected_wage_amount, target.expected_wage_period]
  }
  const cell = () => named('textbox', 'Expected wage for Cy Back')

  it('sits between Priority and Notes', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Cy Back' }] }))
    await render(TransferPlanner)

    const headers = page
      .getByRole('table', { name: 'Buy' })
      .getByRole('columnheader')
      .elements()
      .map((th) => th.textContent.trim())
    expect(headers.slice(3, 6)).toEqual(['Priority', 'Expected wage', 'Notes'])
  })

  it('shows the save’s currency before the figure and its period after', async () => {
    const save = withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Cy Back' }] })
    save.save.display_currency = 'EUR'
    load(save)
    await render(TransferPlanner)

    expect(addonsOf(cell())).toEqual(['€', 'p/w'])
  })

  it('stores what is typed per week when the season has no budget, shows it, and clears it', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Cy Back' }] }))
    await render(TransferPlanner)

    await userEvent.type(cell(), '£3,500')
    await userEvent.keyboard('{Tab}')
    await expect.poll(wageOf).toEqual([3500, 'per_week'])
    await expect.element(cell()).toHaveValue('3,500')

    await userEvent.clear(cell())
    await userEvent.keyboard('{Tab}')
    await expect.poll(wageOf).toEqual([null, null])
  })

  it('stores it in the active season’s budget period', async () => {
    const save = withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Cy Back' }] })
    const season = save.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 500000
    season.wage_budget_period = 'per_annum'
    load(save)
    await render(TransferPlanner)

    await userEvent.type(cell(), '180000')
    await userEvent.keyboard('{Tab}')
    await expect.poll(wageOf).toEqual([180000, 'per_annum'])
    await expect.element(page.getByText('p/a', { exact: true })).toBeVisible()
  })

  it('keeps a target’s own period when its wage is changed', async () => {
    const save = withPlan(plannerSave(), '2027/28', {
      targets: [{ name: 'Cy Back', expected_wage_amount: 3500, expected_wage_period: 'per_week' }],
    })
    const season = save.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 500000
    season.wage_budget_period = 'per_annum'
    load(save)
    await render(TransferPlanner)

    await userEvent.clear(cell())
    await userEvent.type(cell(), '3,600.50')
    await userEvent.keyboard('{Tab}')
    await expect.poll(wageOf).toEqual([3600.5, 'per_week'])
    await expect.element(cell()).toHaveValue('3,600.5')
  })

  it('refuses what is not a number, saying how to write it, and saves nothing', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        targets: [
          { name: 'Cy Back', expected_wage_amount: 2000, expected_wage_period: 'per_week' },
        ],
      }),
    )
    await render(TransferPlanner)
    await expect.element(cell()).toHaveValue('2,000')

    await userEvent.clear(cell())
    await userEvent.type(cell(), 'lots')
    await userEvent.keyboard('{Tab}')

    await expect.element(page.getByText('Enter the wage as a number, such as 3,500')).toBeVisible()
    await expect.element(cell()).toHaveAttribute('aria-invalid', 'true')
    expect(wageOf()).toEqual([2000, 'per_week'])
  })

  it('is kept when the target is removed and put back with Undo', async () => {
    load(
      withPlan(plannerSave(), '2027/28', {
        targets: [
          { name: 'Cy Back', expected_wage_amount: 2000, expected_wage_period: 'per_week' },
        ],
      }),
    )
    await render(TransferPlanner)

    await userEvent.click(named('button', 'Remove Cy Back'))
    await userEvent.click(named('button', 'Undo'))
    await expect.poll(() => doc().transfer_plan_targets.length).toBe(1)
    expect(wageOf()).toEqual([2000, 'per_week'])
  })
})

describe('signed targets', () => {
  const signedSave = () => {
    const save = plannerSave()
    const cara = save.players.find((p) => p.name === 'Cara Clay')!
    return withPlan(save, '2027/28', {
      targets: [
        { name: 'Ann Target' },
        { name: 'Cara Clay', signed_at: '2027-08-14', signed_player_id: cara.id },
        { name: 'Gone Player', signed_at: '2027-08-20' },
      ],
    })
  }

  it('are hidden by default, and counted on the toggle', async () => {
    load(signedSave())
    await render(TransferPlanner)

    await expect.element(named('checkbox', 'Show signed (2)')).not.toBeChecked()
    await expect.element(named('textbox', 'Name for Ann Target')).toBeVisible()
    expect(named('textbox', 'Name for Cara Clay').query()).toBeNull()
  })

  it('read their date and the player, linked, or that the player has since gone', async () => {
    load(signedSave())
    await render(TransferPlanner)

    await userEvent.click(named('checkbox', 'Show signed (2)'))

    const link = page.getByRole('link', { name: 'Signed 14/8/2027: Cara Clay' })
    await expect.element(link).toHaveTextContent('Signed 14/8/2027')
    await expect
      .element(link)
      .toHaveAttribute('href', expect.stringMatching(/^\/squad#player-name-/))
    await expect.element(page.getByText('Signed 20/8/2027 · player since deleted')).toBeVisible()
    expect(bandsOf('Buy')).toEqual(['Medium priority · 1', 'Signed · 2'])
    // Signed rows sort after the outstanding ones.
    expect(targetNames()).toEqual(['Ann Target', 'Cara Clay', 'Gone Player'])
    expect(store.sent).toHaveLength(0)
  })

  it('leave “Every target is signed” and the blank row when all are signed', async () => {
    const save = signedSave()
    save.transfer_plan_targets = save.transfer_plan_targets.filter((t) => t.signed_at !== null)
    load(save)
    await render(TransferPlanner)

    await expect.element(page.getByText('Every target is signed')).toBeVisible()
    await expect.element(named('textbox', 'New target name')).toBeVisible()
  })
})

describe('signing a target', () => {
  const signingSave = () => {
    const save = plannerSave()
    const cara = save.players.find((p) => p.name === 'Cara Clay')!
    return withPlan(save, '2027/28', {
      targets: [
        { name: 'Marc Guéhi', position_group: 'Centre-Back', priority: 'high' },
        { position_group: 'Striker', in_possession_role: 'Poacher' },
        { name: 'Cara Clay', signed_at: '2027-08-14', signed_player_id: cara.id },
      ],
    })
  }
  const signButtons = () =>
    page
      .getByRole('button', { name: /^Sign / })
      .elements()
      .map((button) => button.getAttribute('aria-label'))

  async function renderSigningPlan() {
    load(signingSave())
    await render(TransferPlanner)
  }

  it('is offered on each outstanding row, named for its target', async () => {
    await renderSigningPlan()

    await userEvent.click(named('checkbox', 'Show signed (1)'))

    await expect.element(named('button', 'Sign Marc Guéhi')).toBeVisible()
    expect(signButtons()).toEqual(['Sign Marc Guéhi', 'Sign Striker · Poacher'])
  })

  it('is not offered on a past season’s plan', async () => {
    load(withPlan(plannerSave(), '2026/27', { targets: [{ name: 'Last Year' }] }))
    await render(TransferPlanner)

    await choose('Season', '2026')

    await expect.element(named('textbox', 'Name for Last Year')).toBeVisible()
    expect(signButtons()).toEqual([])
  })

  it('opens the sign entry on the target, landing on Age', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Marc Guéhi'))

    await expect.element(page.getByRole('heading', { name: 'Sign Marc Guéhi' })).toBeVisible()
    await expectCentreBackPrefill('Marc Guéhi')
  })

  it('warns when the target’s name is already in the squad', async () => {
    load(withPlan(plannerSave(), '2027/28', { targets: [{ name: 'ALAN ABLE' }] }))
    await render(TransferPlanner)
    await userEvent.click(named('button', 'Sign ALAN ABLE'))
    await expect.element(page.getByText(/^Alan Able \(24\) is already in the squad/)).toBeVisible()
  })

  it('opens a position-only target on Name', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Striker · Poacher'))

    await expectEmptyNameFocused()
  })

  it('goes back to the row’s Sign… on Esc, saving nothing', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await userEvent.keyboard('24{Escape}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.element(named('button', 'Sign Marc Guéhi')).toHaveFocus()
    expect(store.sent).toHaveLength(0)
  })

  it('goes back to the row’s Sign… when the dialog is closed', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await userEvent.click(named('button', 'Close'))

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.element(named('button', 'Sign Marc Guéhi')).toHaveFocus()
  })

  it('makes the player and marks the target signed in one batch', async () => {
    await renderSigningPlan()
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await submitWithRatings()

    await expectSignedTarget(doc, store, target.id, 'Marc Guéhi')
  })

  it('moves focus to the next outstanding row once the signed one leaves the list', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await submitWithRatings()

    await expect.element(named('button', 'Sign Striker · Poacher')).toHaveFocus()
    expect(named('button', 'Sign Marc Guéhi').query()).toBeNull()
  })

  it('moves focus to the blank row when no outstanding row is left', async () => {
    await renderSigningPlan()

    await userEvent.click(named('button', 'Sign Striker · Poacher'))
    await userEvent.keyboard('Ryan Striker')
    await submitWithRatings()

    await expect.element(named('textbox', 'New target name')).toHaveFocus()
  })

  it('returns focus to the row while signed rows are shown', async () => {
    await renderSigningPlan()

    await userEvent.click(named('checkbox', 'Show signed (1)'))
    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await submitWithRatings()

    await expect.element(named('textbox', 'Name for Marc Guéhi')).toHaveFocus()
    await expect.element(named('checkbox', 'Show signed (2)')).toBeChecked()
  })

  // A 5xl dialog is 64rem, or the screen less 1rem each side; its form, 4rem
  // narrower, splits from 56rem (896px). So the switch is between 960px and
  // 1000px of screen.
  it('keeps the form’s columns apart at every width, side by side only where both fit', async () => {
    await renderSigningPlan()
    const seen: Record<number, string> = {}
    const was = [window.innerWidth, window.innerHeight] as const
    try {
      for (const width of [1440, 1280, 1024, 1000, 960, 900, 768, 700, 640]) {
        await page.viewport(width, 900)
        await userEvent.click(named('button', 'Sign Marc Guéhi'))
        await expect.element(page.getByTestId('registration-panel')).toBeVisible()
        const dialog = page.getByRole('dialog').element().getBoundingClientRect()
        const margin = Math.round(Math.min(dialog.left, width - dialog.right))
        seen[width] = `${formColumns()}, margin ${margin >= 16 ? 'kept' : margin}`
        await userEvent.click(named('button', 'Close'))
        await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
      }
    } finally {
      await page.viewport(...was)
    }
    expect(seen).toEqual({
      1440: 'side by side, margin kept',
      1280: 'side by side, margin kept',
      1024: 'side by side, margin kept',
      1000: 'side by side, margin kept',
      960: 'stacked, margin kept',
      900: 'stacked, margin kept',
      768: 'stacked, margin kept',
      700: 'stacked, margin kept',
      640: 'stacked, margin kept',
    })
  })

  it('refuses a target signed while the form was open', async () => {
    await renderSigningPlan()
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    activeSave.edit([
      {
        op: 'update',
        entity: 'transfer_plan_target',
        row: { ...target, signed_at: '2027-08-01' },
      },
    ])
    await submitWithRatings()

    await expect.element(page.getByText('This target is already signed.')).toBeVisible()
    expect(doc().players.some((p) => p.name === 'Marc Guéhi')).toBe(false)
  })
})

describe('the layout', () => {
  const planned = () => {
    const save = plannerSave()
    const cara = save.players.find((p) => p.name === 'Cara Clay')!
    return withPlan(save, '2027/28', {
      sales: [
        { player: 'Alan Able', priority: 'high' },
        { player: 'Bob Baker', priority: 'low' },
      ],
      targets: [
        { name: 'Ann Target', priority: 'high' },
        { name: 'Cara Clay', signed_at: '2027-08-14', signed_player_id: cara.id },
      ],
    })
  }

  it('reads Buy, then Sell, then Plan notes', async () => {
    load(planned())
    await render(TransferPlanner)

    await expect.element(page.getByRole('table', { name: 'Buy' })).toBeVisible()
    const headings = page.getByRole('heading', { level: 2 }).elements()
    expect(headings.map((h) => h.textContent!.trim())).toEqual(['Buy', 'Sell', 'Plan notes'])
    await expect.element(named('textbox', 'Plan notes')).toBeVisible()
  })

  it('sums up the plan under the title, and says changes save as they are made', async () => {
    load(planned())
    await render(TransferPlanner)

    await expect
      .element(
        page.getByText('2027/28 plan · 2 to sell · 1 target to sign · 1 signed', { exact: true }),
      )
      .toBeVisible()
    await expect
      .element(page.getByText('Every change on this screen saves as you make it.'))
      .toBeVisible()
  })

  it('adds how the wage bill sits against the active season’s budget', async () => {
    const save = planned()
    const season = save.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 10000
    season.wage_budget_period = 'per_week'
    load(save)
    await render(TransferPlanner)

    await expect
      .element(
        page.getByText(
          '2027/28 plan · 2 to sell · 1 target to sign · 1 signed · £8,000 p/w under budget',
        ),
      )
      .toBeVisible()
  })

  it('leaves expected wages out of the bill, and counts a signed target once, as its player (client ADR 0030 §3)', async () => {
    const save = plannerSave()
    const cara = save.players.find((p) => p.name === 'Cara Clay')!
    cara.wage_amount = 1000
    cara.wage_period = 'per_week'
    const season = save.seasons.find((s) => s.label === '2027/28')!
    season.wage_budget = 10000
    season.wage_budget_period = 'per_week'
    const wage = (amount: number) => ({
      expected_wage_amount: amount,
      expected_wage_period: 'per_week' as const,
    })
    load(
      withPlan(save, '2027/28', {
        targets: [
          { name: 'Ann Target', ...wage(5000) },
          { name: 'Cara Clay', signed_at: '2027-08-14', signed_player_id: cara.id, ...wage(3000) },
        ],
      }),
    )
    await render(TransferPlanner)

    // The bill is Alan's 2,000 and Cara's 1,000 as a player; neither expected wage is in it.
    await expect
      .element(
        page.getByText(
          '2027/28 plan · nobody to sell · 1 target to sign · 1 signed · £7,000 p/w under budget',
        ),
      )
      .toBeVisible()
  })

  it('groups both lists under priority bands, with their counts beside the headings', async () => {
    load(planned())
    await render(TransferPlanner)

    await expect.element(page.getByRole('table', { name: 'Sell' })).toBeVisible()
    expect(bandsOf('Sell')).toEqual(['High priority · 1', 'Low priority · 1'])
    expect(bandsOf('Buy')).toEqual(['High priority · 1'])
    await expect.element(page.getByText('1 to sign', { exact: true })).toBeVisible()
    await expect.element(page.getByText('2 players', { exact: true })).toBeVisible()
  })

  it('shows when a sold player’s contract ends', async () => {
    const save = planned()
    save.players.find((p) => p.name === 'Alan Able')!.contract_expiry = '2028-06-30'
    load(save)
    await render(TransferPlanner)

    await expect.element(page.getByRole('columnheader', { name: 'Contract ends' })).toBeVisible()
    expect(rowsOf('Sell')[0]).toContain('30/6/2028')
  })

  it('says a past season’s plan stays editable, but signing is for the active season', async () => {
    load(withPlan(planned(), '2026/27'))
    await render(TransferPlanner)

    await choose('Season', '2026')

    await expect.element(page.getByText('Viewing 2026/27, a past season')).toBeVisible()
    await expect
      .element(
        page.getByText(
          'Its plan stays editable as a record of what was intended. Signing is for the active season only.',
        ),
      )
      .toBeVisible()
    await expect
      .element(page.getByText('2026/27 plan · nobody to sell · 0 targets left · 0 signed'))
      .toBeVisible()
  })
})
