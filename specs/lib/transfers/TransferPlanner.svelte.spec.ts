// The transfer planner, in Chromium over the one active save and a scripted
// store, so every edit goes through the real queue.
import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { Batch, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import TransferPlanner from '#lib/transfers/TransferPlanner.svelte'
import { named } from '../players/testing/named.ts'
import { appliedFor, type ScriptedStore } from '../save/testing/scripted-store'
import { plannerSave, withPlan } from './testing/plan'

const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../save/testing/scripted-store')
  const { plannerSave } = await import('./testing/plan')
  const store = scriptedStore()
  shared.store = store
  const bundle = plannerSave()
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

/** Load `doc` as the active save, as the store last returned it. */
function load(doc: SaveBundle): void {
  activeSave.current = { revision: 0, document: doc }
}

beforeEach(async () => {
  await activeSave.boot()
  await activeSave.settled()
  load(plannerSave())
})
afterEach(() =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, 1))
    }
    expect(activeSave.saving).toBe('idle')
  }),
)

const doc = () => activeSave.current!.document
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
    render(TransferPlanner)

    await expect.element(page.getByText('No transfer plan for 2027/28')).toBeVisible()
    expect(page.getByRole('table').query()).toBeNull()
    expect(store.sent).toHaveLength(0)
  })

  it('starts an empty plan, which shows both tables in full', async () => {
    render(TransferPlanner)

    await userEvent.click(named('button', 'Start a plan for 2027/28'))

    await expect.element(page.getByRole('table', { name: 'Sell' })).toBeVisible()
    await expect.element(page.getByText('Nobody on the sell list')).toBeVisible()
    await expect.element(addSale()).toBeVisible()
    await expect.element(page.getByRole('table', { name: 'Buy' })).toBeVisible()
    await expect.element(named('textbox', 'New target name')).toBeVisible()
    await expect.element(named('textbox', 'Plan notes')).toBeVisible()
    expect(writes()).toEqual([expect.objectContaining({ op: 'create', entity: 'transfer_plan' })])
  })

  it('says a past season’s plan can still be started', async () => {
    render(TransferPlanner)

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
    render(TransferPlanner)

    await expect
      .element(page.getByRole('link', { name: 'Set one up in season settings' }))
      .toHaveAttribute('href', '/settings')
    expect(picker().query()).toBeNull()
  })
})

describe('plan notes', () => {
  it('writes the notes as they are typed', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    render(TransferPlanner)

    await userEvent.type(named('textbox', 'Plan notes'), 'Sell before buying')

    await expect.poll(() => doc().transfer_plans[0]!.notes).toBe('Sell before buying')
    expect(writes()[0]).toMatchObject({ op: 'update', entity: 'transfer_plan' })
  })
})

describe('the sell list', () => {
  it('adds a player from the select at its foot, at Medium', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    render(TransferPlanner)

    await choose('Add a player to sell', 'Alan')

    await expect.element(named('combobox', 'Priority for Alan Able')).toHaveValue('Medium')
    expect(rowsOf('Sell')[0]).toContain('Alan Able')
    // His wage, read-only beside his name.
    expect(rowsOf('Sell')[0]).toContain('2,000 p/w')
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
    render(TransferPlanner)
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

  it('reads a sold player’s position group beside his name', async () => {
    const save = withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] })
    const alan = save.players.find((p) => p.name === 'Alan Able')!
    save.player_positions = [{ player_id: alan.id, slot_code: 'DC' }]
    load(save)
    render(TransferPlanner)

    await expect.poll(() => rowsOf('Sell')[0]).toContain('Centre-Back · 24 · 2,000 p/w')
  })

  it('writes nothing when the same priority is picked again', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    render(TransferPlanner)

    await choose('Priority for Alan Able', 'Medium')

    await expect.element(named('combobox', 'Priority for Alan Able')).toHaveValue('Medium')
    expect(store.sent).toHaveLength(0)
  })

  it('writes a sale’s notes, and removes it with ×', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    render(TransferPlanner)

    await userEvent.type(named('textbox', 'Notes for Alan Able'), 'Offers over 2m')
    await expect.poll(() => doc().transfer_plan_sales[0]!.notes).toBe('Offers over 2m')

    await userEvent.click(named('button', 'Remove Alan Able'))

    await expect.element(page.getByText('Nobody on the sell list')).toBeVisible()
    expect(doc().transfer_plan_sales).toEqual([])
  })
  it('puts a removed sale back, notes and all, with Undo', async () => {
    load(withPlan(plannerSave(), '2027/28', { sales: [{ player: 'Alan Able' }] }))
    render(TransferPlanner)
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
    render(TransferPlanner)

    await userEvent.click(named('button', 'Remove Alan Able'))
    await expect.element(page.getByText('Removed Alan Able from the sell list.')).toBeVisible()
    await choose('Add a player to sell', 'Alan Able')
    await expect.element(named('textbox', 'Notes for Alan Able')).toBeVisible()
    await userEvent.click(named('button', 'Undo'))

    expect(page.getByText('Removed Alan Able from the sell list.').query()).toBeNull()
    expect(doc().transfer_plan_sales).toHaveLength(1)
  })
})

describe('the buy list', () => {
  it('adds a target from the blank row on Enter, and returns focus to its Target cell', async () => {
    load(withPlan(plannerSave(), '2027/28'))
    render(TransferPlanner)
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
    render(TransferPlanner)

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
    render(TransferPlanner)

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
    render(TransferPlanner)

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
    render(TransferPlanner)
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
    render(TransferPlanner)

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
    render(TransferPlanner)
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
    render(TransferPlanner)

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
    render(TransferPlanner)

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
    render(TransferPlanner)

    await expect.element(named('checkbox', 'Show signed (2)')).not.toBeChecked()
    await expect.element(named('textbox', 'Name for Ann Target')).toBeVisible()
    expect(named('textbox', 'Name for Cara Clay').query()).toBeNull()
  })

  it('read their date and the player, linked, or that the player has since gone', async () => {
    load(signedSave())
    render(TransferPlanner)

    await userEvent.click(named('checkbox', 'Show signed (2)'))

    await expect
      .element(page.getByRole('cell', { name: /✓ Signed 14\/8\/2027 — Cara Clay$/ }))
      .toBeVisible()
    const link = page.getByRole('link', { name: 'Cara Clay' })
    await expect
      .element(link)
      .toHaveAttribute('href', expect.stringMatching(/^\/squad#player-name-/))
    await expect.element(page.getByText('✓ Signed 20/8/2027 — player since deleted')).toBeVisible()
    // Signed rows sort after the outstanding ones.
    expect(targetNames()).toEqual(['Ann Target', 'Cara Clay', 'Gone Player'])
    expect(store.sent).toHaveLength(0)
  })

  it('leave “Every target is signed” and the blank row when all are signed', async () => {
    const save = signedSave()
    save.transfer_plan_targets = save.transfer_plan_targets.filter((t) => t.signed_at !== null)
    load(save)
    render(TransferPlanner)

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

  /** The ratings a player needs beyond what the target prefills. */
  async function rate() {
    await userEvent.click(named('slider', 'Current ability'))
    await userEvent.keyboard('3')
    await userEvent.click(named('slider', 'Potential'))
    await userEvent.keyboard('4')
  }

  it('is offered on each outstanding row, named for its target', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('checkbox', 'Show signed (1)'))

    await expect.element(named('button', 'Sign Marc Guéhi')).toBeVisible()
    expect(signButtons()).toEqual(['Sign Marc Guéhi', 'Sign Striker · Poacher'])
  })

  it('is not offered on a past season’s plan', async () => {
    load(withPlan(plannerSave(), '2026/27', { targets: [{ name: 'Last Year' }] }))
    render(TransferPlanner)

    await choose('Season', '2026')

    await expect.element(named('textbox', 'Name for Last Year')).toBeVisible()
    expect(signButtons()).toEqual([])
  })

  it('opens the sign entry on the target, landing on Age', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Marc Guéhi'))

    await expect.element(page.getByRole('heading', { name: 'Sign Marc Guéhi' })).toBeVisible()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
    await expect
      .element(named('gridcell', 'DC, Centre-Back'))
      .toHaveAttribute('aria-selected', 'true')
    await expect
      .element(named('button', 'Contract & registration'))
      .toHaveAttribute('aria-expanded', 'true')
  })

  it('opens a position-only target on Name', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Striker · Poacher'))

    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('')
  })

  it('goes back to the row’s Sign… on Esc, saving nothing', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await userEvent.keyboard('24{Escape}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.element(named('button', 'Sign Marc Guéhi')).toHaveFocus()
    expect(store.sent).toHaveLength(0)
  })

  it('goes back to the row’s Sign… when the dialog is closed', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await userEvent.click(named('button', 'Close'))

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    await expect.element(named('button', 'Sign Marc Guéhi')).toHaveFocus()
  })

  it('makes the player and marks the target signed in one batch', async () => {
    load(signingSave())
    render(TransferPlanner)
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    const player = doc().players.find((p) => p.name === 'Marc Guéhi')!
    expect(doc().transfer_plan_targets.find((t) => t.id === target.id)).toMatchObject({
      signed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      signed_player_id: player.id,
    })
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0]!.batch.writes).toEqual([
      expect.objectContaining({ op: 'create', entity: 'player' }),
      expect.objectContaining({ op: 'update', entity: 'transfer_plan_target' }),
    ])
  })

  it('moves focus to the next outstanding row once the signed one leaves the list', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(named('button', 'Sign Striker · Poacher')).toHaveFocus()
    expect(named('button', 'Sign Marc Guéhi').query()).toBeNull()
  })

  it('moves focus to the blank row when no outstanding row is left', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('button', 'Sign Striker · Poacher'))
    await userEvent.keyboard('Ryan Striker')
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(named('textbox', 'New target name')).toHaveFocus()
  })

  it('returns focus to the row while signed rows are shown', async () => {
    load(signingSave())
    render(TransferPlanner)

    await userEvent.click(named('checkbox', 'Show signed (1)'))
    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(named('textbox', 'Name for Marc Guéhi')).toHaveFocus()
    await expect.element(named('checkbox', 'Show signed (2)')).toBeChecked()
  })

  it('refuses a target signed while the form was open', async () => {
    load(signingSave())
    render(TransferPlanner)
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.click(named('button', 'Sign Marc Guéhi'))
    activeSave.edit([
      {
        op: 'update',
        entity: 'transfer_plan_target',
        row: { ...target, signed_at: '2027-08-01' },
      },
    ])
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByText('This target is already signed.')).toBeVisible()
    expect(doc().players.some((p) => p.name === 'Marc Guéhi')).toBe(false)
  })
})
