import { ENTITY_SCHEMAS, type Player, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import { applyEdits, checkEdits } from '#lib/save/write-queue.ts'
import {
  addSale,
  addTarget,
  byPriority,
  planOf,
  removeEntry,
  setTargetGroup,
  bandsOf,
  expectedWageOf,
  saleDetail,
  signedText,
  startPlan,
  summaryText,
  toggleSell,
} from '#lib/transfers/plan.ts'
import { clubRows } from '#specs/fixtures/clubRows.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

const seasonOf = (save: SaveBundle) => save.seasons[0]!.id
const playerIds = (save: SaveBundle) => save.players.map((p) => p.id)

/** `save` with `edits` applied, after checking the package accepts them. */
function applied(save: SaveBundle, edits: Parameters<typeof applyEdits>[1]): SaveBundle {
  expect(checkEdits(save, edits)).toEqual([])
  return applyEdits(save, edits)
}

describe('starting a plan', () => {
  it('creates an empty plan for the season', () => {
    const save = newSave()
    const after = applied(save, startPlan(seasonOf(save)))

    const plan = planOf(after, seasonOf(save))
    expect(plan).toMatchObject({ season_id: seasonOf(save), notes: null })
  })

  it('finds no plan for a season without one', () => {
    expect(planOf(newSave(), crypto.randomUUID())).toBeNull()
  })
})

describe('the sell list', () => {
  it('adds a player at medium priority', () => {
    let save = newSave()
    save = applied(save, startPlan(seasonOf(save)))
    const plan = planOf(save, seasonOf(save))!
    save = applied(save, addSale(plan.id, playerIds(save)[0]!))

    expect(save.transfer_plan_sales).toEqual([
      expect.objectContaining({
        plan_id: plan.id,
        player_id: playerIds(save)[0],
        priority: 'medium',
      }),
    ])
  })

  it('creates the plan in the same action when the Sell toggle is the first ask', () => {
    const save = newSave()
    const edits = toggleSell(save, seasonOf(save), playerIds(save)[0]!)
    const after = applied(save, edits)

    expect(after.transfer_plans).toHaveLength(1)
    expect(after.transfer_plan_sales).toEqual([
      expect.objectContaining({ plan_id: after.transfer_plans[0]!.id, priority: 'medium' }),
    ])
  })

  it('toggling off removes the sale', () => {
    let save = newSave()
    save = applied(save, toggleSell(save, seasonOf(save), playerIds(save)[0]!))
    save = applied(save, toggleSell(save, seasonOf(save), playerIds(save)[0]!))

    expect(save.transfer_plan_sales).toEqual([])
    // The plan the toggle asked for stays.
    expect(save.transfer_plans).toHaveLength(1)
  })

  it('adds to the season’s existing plan without starting another', () => {
    let save = newSave()
    save = applied(save, startPlan(seasonOf(save)))
    const edits = toggleSell(save, seasonOf(save), playerIds(save)[0]!)

    expect(edits.map((e) => e.entity)).toEqual(['transfer_plan_sale'])
    save = applied(save, edits)
    expect(save.transfer_plan_sales[0]!.plan_id).toBe(save.transfer_plans[0]!.id)
  })

  it('removes an entry by its id', () => {
    let save = newSave()
    save = applied(save, toggleSell(save, seasonOf(save), playerIds(save)[0]!))
    save = applied(save, removeEntry('transfer_plan_sale', save.transfer_plan_sales[0]!.id))

    expect(save.transfer_plan_sales).toEqual([])
  })
})

describe('targets', () => {
  const withPlan = () => {
    const save = newSave()
    const after = applied(save, startPlan(seasonOf(save)))
    return { save: after, plan: planOf(after, seasonOf(save))! }
  }

  it('adds a target by name at medium, storing blank text as null', () => {
    const { save, plan } = withPlan()
    const edits = addTarget(plan.id, {
      name: '  Ann Target ',
      position_group: null,
      in_possession_role: null,
    })
    const after = applied(save, edits!)

    expect(after.transfer_plan_targets).toEqual([
      expect.objectContaining({ name: 'Ann Target', position_group: null, priority: 'medium' }),
    ])
  })

  it('adds a target that is only a position', () => {
    const { save, plan } = withPlan()
    const edits = addTarget(plan.id, {
      name: ' ',
      position_group: 'Centre-Back',
      in_possession_role: null,
    })
    const after = applied(save, edits!)

    expect(after.transfer_plan_targets).toEqual([
      expect.objectContaining({ name: null, position_group: 'Centre-Back' }),
    ])
  })

  it('adds nothing without a name or a group', () => {
    const { plan } = withPlan()
    expect(
      addTarget(plan.id, { name: '  ', position_group: null, in_possession_role: null }),
    ).toBeNull()
  })

  it('changing the group clears a role the new group does not have', () => {
    const target = ENTITY_SCHEMAS.transfer_plan_target.parse({
      id: crypto.randomUUID(),
      plan_id: crypto.randomUUID(),
      position_group: 'Centre-Back',
      in_possession_role: 'Ball-Playing Centre-Back',
    })

    expect(setTargetGroup(target, 'Goalkeeper')).toMatchObject({
      position_group: 'Goalkeeper',
      in_possession_role: null,
    })
    expect(setTargetGroup(target, null)).toMatchObject({
      position_group: null,
      in_possession_role: null,
    })
    expect(setTargetGroup(target, 'Centre-Back')).toMatchObject({
      in_possession_role: 'Ball-Playing Centre-Back',
    })
  })
})

describe('the order', () => {
  it('sorts by priority, then by when the entry was added', () => {
    const entry = (priority: 'high' | 'medium' | 'low', created_at?: string) => ({
      id: `${priority}-${created_at ?? 'new'}`,
      priority,
      created_at,
    })
    const entries = [
      entry('low', '2027-01-01T00:00:00.000Z'),
      entry('medium'),
      entry('high', '2027-03-01T00:00:00.000Z'),
      entry('medium', '2027-02-01T00:00:00.000Z'),
      entry('high', '2027-01-01T00:00:00.000Z'),
    ]

    expect(byPriority(entries).map((e) => e.id)).toEqual([
      'high-2027-01-01T00:00:00.000Z',
      'high-2027-03-01T00:00:00.000Z',
      'medium-2027-02-01T00:00:00.000Z',
      // Not yet stored, so added last of all.
      'medium-new',
      'low-2027-01-01T00:00:00.000Z',
    ])
  })
})

describe('a signed target', () => {
  const signed = (signed_player_id: string | null) =>
    ENTITY_SCHEMAS.transfer_plan_target.parse({
      id: crypto.randomUUID(),
      plan_id: crypto.randomUUID(),
      name: 'Ann Target',
      signed_at: '2027-08-14',
      signed_player_id,
    })

  it('reads its date and the player it produced', () => {
    const save = newSave()
    const player = save.players[0]!

    expect(signedText(signed(player.id), save.players)).toEqual({
      text: 'Signed 14/8/2027',
      player,
    })
  })

  it('says when that player has since been deleted', () => {
    expect(signedText(signed(null), newSave().players)).toEqual({
      text: 'Signed 14/8/2027 · player since deleted',
      player: null,
    })
  })
})

describe('the priority bands', () => {
  const entry = (priority: 'high' | 'medium' | 'low', id: string) => ({ id, priority })

  it('groups ordered entries under a band for each priority they use, with its count', () => {
    const entries = [entry('high', 'a'), entry('high', 'b'), entry('low', 'c')]

    expect(bandsOf(entries)).toEqual([
      { key: 'high', label: 'High priority', entries: [entries[0], entries[1]] },
      { key: 'low', label: 'Low priority', entries: [entries[2]] },
    ])
  })

  it('is empty with no entries', () => {
    expect(bandsOf([])).toEqual([])
  })
})

describe('a sold player’s line', () => {
  const { player: newPlayer } = clubRows({})
  const player = (fields: Partial<Player>) => newPlayer('Marcus Hale', fields)

  it('reads their positions, age and wage', () => {
    const marcus = player({ age: 33, wage_amount: 9500, wage_period: 'per_week' })

    expect(saleDetail(marcus, ['DM', 'MC'], 'GBP')).toBe('DM, M (C) · 33 yrs · £9,500 p/w')
  })

  it('says No wage, and leaves out what is not known', () => {
    expect(saleDetail(player({ age: null, wage_amount: null, wage_period: null }), [], 'GBP')).toBe(
      'No wage',
    )
  })
})

describe('the summary line', () => {
  const base = {
    label: '2025/26',
    toSell: 2,
    toSign: 5,
    signed: 1,
    past: false,
    budget: null,
    currency: 'GBP',
  }

  it('counts the plan and says how the bill sits against the budget', () => {
    expect(summaryText({ ...base, budget: { headroom: 9450, period: 'per_week' } })).toBe(
      '2025/26 plan · 2 to sell · 5 targets to sign · 1 signed · £9,450 p/w under budget',
    )
  })

  it('names an overspend, and a bill on budget', () => {
    expect(summaryText({ ...base, budget: { headroom: -1200.4, period: 'per_week' } })).toBe(
      '2025/26 plan · 2 to sell · 5 targets to sign · 1 signed · £1,200 p/w over budget',
    )
    expect(summaryText({ ...base, budget: { headroom: 0.3, period: 'per_annum' } })).toBe(
      '2025/26 plan · 2 to sell · 5 targets to sign · 1 signed · on budget',
    )
  })

  it('reads a past season’s outstanding targets as left, with nobody to sell', () => {
    expect(
      summaryText({ ...base, label: '2024/25', toSell: 0, toSign: 1, signed: 2, past: true }),
    ).toBe('2024/25 plan · nobody to sell · 1 target left · 2 signed')
  })

  it('counts one target to sign in the singular', () => {
    expect(summaryText({ ...base, toSign: 1 })).toBe(
      '2025/26 plan · 2 to sell · 1 target to sign · 1 signed',
    )
  })
})

describe('an expected wage as typed (client ADR 0030 §2)', () => {
  it.each([
    ['3500', 3500],
    ['3,500', 3500],
    ['£3,500', 3500],
    [' € 12,500.50 ', 12500.5],
    ['0', 0],
  ])('reads %j as %d, in the period given', (text, amount) => {
    expect(expectedWageOf(text, 'per_annum')).toEqual({
      expected_wage_amount: amount,
      expected_wage_period: 'per_annum',
    })
  })

  it('reads a cleared cell as no expectation', () => {
    expect(expectedWageOf('  ', 'per_week')).toEqual({
      expected_wage_amount: null,
      expected_wage_period: null,
    })
  })

  it.each(['3.5k', '-200', 'abc', '£', '35,00', '3 5 0 0', '1.234', '3,5000'])(
    'refuses %j',
    (text) => {
      expect(expectedWageOf(text, 'per_week')).toBeNull()
    },
  )
})
