// The depth chart's formation tabs (ADR 0019 §§6–9) over the one active save,
// booted on a scripted store so every edit goes through the real queue.
import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import { openGridOnArrival } from '#lib/shell/arrival.ts'
import { addFormation } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import Page from '../../../src/routes/(app)/+page.svelte'
import { appliedFor, type ScriptedStore } from '../../lib/save/testing/scripted-store'
import { named } from '../../lib/players/testing/named.ts'

const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../../lib/save/testing/scripted-store')
  const { newSave } = await import('../../lib/storage/testing/fixtures')
  const store = scriptedStore()
  shared.store = store
  const bundle = newSave()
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
const doc = () => activeSave.current!.document
const club = () => activeSave.activeClub!

/** Store whatever the queue sent, each batch one revision on. */
const drain = () =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, activeSave.current!.revision + 1))
    }
    expect(activeSave.saving).toBe('idle')
  })

beforeEach(async () => {
  await activeSave.boot()
  // The store holds what the screen shows: a delete reloads the save, and
  // should find the delete made.
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve(JSON.parse(JSON.stringify(activeSave.current))),
  )
  const document = doc()
  document.formations = []
  document.formation_positions = []
  document.depth_slots = []
  document.clubs[0].active_formation_id = null
})
afterEach(async () => {
  activeSave.reloading = false
  vi.restoreAllMocks()
  await drain()
})

/** Give the club these presets as formations, the first active, through the queue. */
async function given(...names: string[]) {
  for (const name of names) {
    const preset = PRESETS.find((p) => p.name === name)!
    expect(activeSave.edit(addFormation(doc(), club(), name, preset.slots)).ok).toBe(true)
  }
  if (names.length > 0) {
    const first = doc().formations.find((f) => f.name === names[0])!
    activeSave.edit([
      { op: 'update', entity: 'club', row: { ...club(), active_formation_id: first.id } },
    ])
  }
  await drain()
}

const tab = (name: string) => named('tab', name)
const tabNames = () =>
  page
    .getByRole('tab')
    .elements()
    .map((el) => el.textContent.trim())
const activeName = () => activeSave.activeFormation?.name
const gridDialog = () => page.getByRole('dialog', { name: 'New formation' })

describe('a club with no formation', () => {
  it('asks for a shape: the ten presets and Custom…', async () => {
    render(Page)

    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    const choices = page.getByRole('group', { name: 'Presets' }).getByRole('button')
    expect(choices.elements().map((el) => el.textContent.trim())).toEqual([
      ...PRESETS.map((p) => p.name),
      'Custom…',
    ])
    expect(page.getByRole('tab').elements()).toEqual([])
  })

  it('makes a picked preset its first, active formation', async () => {
    render(Page)

    await named('button', '4-2-3-1').click()

    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName()).toBe('4-2-3-1')
    expect(
      page
        .getByRole('grid', { name: 'Depth chart' })
        .getByRole('rowheader')
        .elements()
        .map((cell) => cell.textContent.trim()),
    ).toEqual('GK DL DCL DCR DR DML DMR AML AMC AMR ST'.split(' '))
    expect(store.sent).toHaveLength(1)
  })

  it('opens the grid dialog from Custom…', async () => {
    render(Page)

    await named('button', 'Custom…').click()
    await expect.element(gridDialog()).toBeVisible()
    await gridDialog().getByRole('button', { name: '3-4-3' }).click()
    await named('button', 'Save formation').click()

    await expect.element(tab('3-4-3')).toHaveAttribute('aria-selected', 'true')
    expect(activeName()).toBe('3-4-3')
  })

  it('opens the grid dialog on arrival when setup asked for it, once', async () => {
    openGridOnArrival()
    const first = await render(Page)
    await expect.element(gridDialog()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await first.unmount()

    render(Page)
    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    await expect.element(gridDialog()).not.toBeInTheDocument()
  })
})

describe('the formation tabs', () => {
  it('lists the formations in tab order with the active one open', async () => {
    await given('4-4-2', '4-2-3-1')
    render(Page)

    expect(tabNames()).toEqual(['4-4-2', '4-2-3-1'])
    await expect.element(tab('4-4-2')).toHaveAttribute('aria-selected', 'true')
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '-1')
    await expect.element(page.getByRole('tabpanel')).toBeVisible()
  })

  it('moves the active formation when a tab is picked', async () => {
    await given('4-4-2', '4-2-3-1')
    render(Page)

    await tab('4-2-3-1').click()

    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName()).toBe('4-2-3-1')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    // Picking the open tab again writes nothing.
    await drain()
    await tab('4-2-3-1').click()
    expect(store.sent).toEqual([])
  })

  it('moves between tabs with the arrow keys, Home and End', async () => {
    await given('4-4-2', '4-2-3-1', '3-4-3')
    render(Page)
    await tab('4-4-2').click()

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    expect(activeName()).toBe('4-2-3-1')
    await userEvent.keyboard('{End}')
    await expect.element(tab('3-4-3')).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}')
    expect(activeName()).toBe('3-4-3')
    await userEvent.keyboard('{ArrowLeft}')
    expect(activeName()).toBe('4-2-3-1')
    await userEvent.keyboard('{Home}')
    expect(activeName()).toBe('4-4-2')
    await userEvent.keyboard('{ArrowLeft}')
    await userEvent.keyboard('x')
    expect(activeName()).toBe('4-4-2')
  })

  it('offers the first tab when none is active', async () => {
    await given('4-4-2', '4-2-3-1')
    activeSave.edit([
      { op: 'update', entity: 'club', row: { ...club(), active_formation_id: null } },
    ])
    render(Page)

    await expect
      .element(page.getByText('Pick a tab to make it the active formation.'))
      .toBeVisible()
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '-1')
  })

  it('appends a formation from "+", opens it and makes it active', async () => {
    await given('4-4-2')
    render(Page)

    await named('button', 'New formation').click()
    await gridDialog().getByRole('button', { name: '5-3-2 (wing-backs)' }).click()
    await page.getByLabelText('Name', { exact: true }).fill('Back five')
    await named('button', 'Save formation').click()

    expect(tabNames()).toEqual(['4-4-2', 'Back five'])
    await expect.element(tab('Back five')).toHaveAttribute('aria-selected', 'true')
    expect(activeName()).toBe('Back five')
  })

  it('allows the same shape twice', async () => {
    await given('4-4-2', '4-4-2')
    render(Page)

    expect(tabNames()).toEqual(['4-4-2', '4-4-2'])
  })
})

describe('editing a tab', () => {
  it('renames the open tab', async () => {
    await given('4-4-2')
    render(Page)

    await named('button', 'Rename…').click()
    const name = page.getByLabelText('Name', { exact: true })
    await expect.element(name).toHaveValue('4-4-2')
    await name.fill('  ')
    await expect.element(named('button', 'Rename')).toBeDisabled()
    await name.fill('Plan A')
    await named('button', 'Rename').click()

    await expect.element(tab('Plan A')).toBeVisible()
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the rename with nothing changed on Esc', async () => {
    await given('4-4-2')
    render(Page)
    await named('button', 'Rename…').click()
    await page.getByLabelText('Name', { exact: true }).fill('Plan A')

    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    expect(tabNames()).toEqual(['4-4-2'])
  })

  it('ignores Enter on a blank name', async () => {
    await given('4-4-2')
    render(Page)
    await named('button', 'Rename…').click()
    await page.getByLabelText('Name', { exact: true }).fill(' ')

    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(store.sent).toEqual([])
  })

  it('moves the open tab left and right, never past an end', async () => {
    await given('4-4-2', '4-2-3-1')
    render(Page)

    await expect.element(named('button', 'Move left')).toBeDisabled()
    await named('button', 'Move right').click()
    expect(tabNames()).toEqual(['4-2-3-1', '4-4-2'])
    await expect.element(named('button', 'Move right')).toBeDisabled()
    await named('button', 'Move left').click()
    expect(tabNames()).toEqual(['4-4-2', '4-2-3-1'])
  })

  it("says why an edit wasn't made", async () => {
    await given('4-4-2', '4-2-3-1')
    render(Page)

    activeSave.reloading = true
    await tab('4-2-3-1').click()
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')

    activeSave.reloading = false
    vi.spyOn(activeSave, 'edit').mockReturnValueOnce({
      ok: false,
      reason: 'invalid',
      rejections: [
        {
          entity: 'formation',
          id: null,
          label: null,
          index: null,
          rule: 'shape',
          path: [],
          message: 'The store said no.',
        },
      ],
    })
    await named('button', 'Rename…').click()
    await named('button', 'Rename').click()
    await expect.element(page.getByRole('alert').first()).toHaveTextContent('The store said no.')
    await expect.element(page.getByRole('dialog')).toBeVisible()
  })
})

describe('deleting a formation', () => {
  /** Put the club's first two players on the open formation's chart. */
  function fillChart() {
    const formation = activeSave.activeFormation!
    const [alan, bob] = doc().players
    const at = (code: string) =>
      doc().formation_positions.find(
        (p) => p.formation_id === formation.id && p.slot_code === code,
      )!
    activeSave.edit(
      [
        [at('GK'), alan, 1],
        [at('DL'), alan, 1],
        [at('ST'), bob, 1],
      ].map(([position, player, rank]) => ({
        op: 'create' as const,
        entity: 'depth_slot' as const,
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: (position as { id: string }).id,
          player_id: (player as { id: string }).id,
          rank,
        }),
      })),
    )
  }

  it('names who leaves the chart, and makes the first remaining tab active', async () => {
    await given('4-4-2', '4-2-3-1', '3-4-3')
    activeSave.edit([
      {
        op: 'update',
        entity: 'club',
        row: { ...club(), active_formation_id: doc().formations[1].id },
      },
    ])
    fillChart()
    render(Page)

    await named('button', 'Delete…').click()
    const confirm = page.getByRole('alertdialog')
    await expect.element(confirm).toHaveAccessibleName('Delete 4-2-3-1?')
    await expect
      .element(confirm)
      .toHaveAccessibleDescription(
        'Alan Able and Bob Baker leave the chart, and stay in the squad. This can’t be undone.',
      )
    await expect.element(named('button', 'Cancel')).toHaveFocus()
    await named('button', 'Delete formation').click()

    expect(tabNames()).toEqual(['4-4-2', '3-4-3'])
    expect(activeName()).toBe('4-4-2')
    expect(doc().depth_slots).toEqual([])
  })

  it('names one player in the singular', async () => {
    await given('4-4-2')
    const formation = activeSave.activeFormation!
    const gk = doc().formation_positions.find(
      (p) => p.formation_id === formation.id && p.slot_code === 'GK',
    )!
    activeSave.edit([
      {
        op: 'create',
        entity: 'depth_slot',
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: gk.id,
          player_id: doc().players[0].id,
          rank: 1,
        }),
      },
    ])
    render(Page)

    await named('button', 'Delete…').click()
    await expect
      .element(page.getByRole('alertdialog'))
      .toHaveAccessibleDescription(
        'Alan Able leaves the chart, and stays in the squad. This can’t be undone.',
      )
  })

  it('returns to the empty state after the last formation', async () => {
    await given('4-4-2')
    render(Page)

    await named('button', 'Delete…').click()
    await expect
      .element(page.getByRole('alertdialog'))
      .toHaveAccessibleDescription('Nobody is on its chart. This can’t be undone.')
    await named('button', 'Delete formation').click()

    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    expect(club().active_formation_id).toBeNull()
  })

  it('keeps the formation on Cancel', async () => {
    await given('4-4-2')
    render(Page)
    await named('button', 'Delete…').click()

    await named('button', 'Cancel').click()

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(tabNames()).toEqual(['4-4-2'])
  })

  it('keeps the confirm open when the delete is refused', async () => {
    await given('4-4-2')
    render(Page)
    await named('button', 'Delete…').click()

    activeSave.reloading = true
    await named('button', 'Delete formation').click()

    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(tabNames()).toEqual(['4-4-2'])
  })
})

describe('the depth chart', () => {
  const cell = (name: string) => named('gridcell', name)
  const announced = () => page.getByTestId('announcer')
  const idOf = (name: string) => doc().players.find((p) => p.name === name)!.id
  const slotsAt = (code: string) => {
    const position = doc().formation_positions.find(
      (fp) => fp.slot_code === code && fp.formation_id === club().active_formation_id,
    )!
    return doc()
      .depth_slots.filter((s) => s.formation_position_id === position.id)
      .sort((a, b) => a.rank - b.rank)
      .map((s) => doc().players.find((p) => p.id === s.player_id)!.name)
  }

  /**
   * A 4-2-3-1 open, Alan Able a natural AMC and Bob Baker a natural ST. Neither
   * is foreign, so neither carries a registration tag.
   */
  async function chart() {
    activeSave.edit([
      {
        op: 'update',
        entity: 'player',
        row: { ...doc().players[0], counts_as_foreign: false },
        positions: ['AMC'],
      },
      {
        op: 'update',
        entity: 'player',
        row: { ...doc().players[1], best_role: 'Poacher', counts_as_foreign: false },
        positions: ['ST'],
      },
    ])
    await given('4-2-3-1')
    render(Page)
    await expect.element(page.getByRole('grid', { name: 'Depth chart' })).toBeVisible()
  }

  const focus = (name: string) => (cell(name).element() as HTMLElement).focus()

  it('fills a slot from the slot side: Enter, then pick from Who plays AMC #1?', async () => {
    await chart()
    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}')
    const picker = page.getByRole('dialog', { name: 'Who plays AMC #1?' })
    await expect.element(picker).toBeVisible()
    const options = picker.getByRole('option').elements()
    expect(options.map((o) => o.textContent.replace(/\s+/g, ' ').trim())).toEqual([
      'Alan Able unassigned',
      'Bob Baker out of position · unassigned',
    ])
    await userEvent.keyboard('{Enter}')

    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
    await expect.element(cell('AMC #1, Alan Able, 3 first team')).toHaveFocus()
  })

  it('shows each player’s registration tags in the chart and the squad list', async () => {
    await chart()
    activeSave.edit([
      { op: 'update', entity: 'player', row: { ...doc().players[0], counts_as_foreign: null } },
    ])
    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Enter}')

    const unknown = 'Registered, and foreign status is unknown'
    const slot = cell('AMC #1, Alan Able, 3 first team, registered, and foreign status is unknown')
    await expect.element(slot.getByRole('img', { name: unknown })).toHaveTextContent('F?')
    const row = page.getByRole('option', { name: /^Alan Able/ })
    await expect.element(row.getByRole('img', { name: unknown })).toBeVisible()
    expect(page.getByRole('grid').getByRole('combobox').query()).toBeNull()
  })

  it('shows the open tab’s depth risk, as the chart changes', async () => {
    await chart()
    const risk = page.getByRole('region', { name: 'Depth risk' })
    await expect.element(risk).toBeVisible()
    expect(risk.getByText('Critical: Nobody is assigned.').elements()).toHaveLength(11)

    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Enter}')

    await expect.element(risk.getByText('Warning: No backup for Alan Able.')).toBeVisible()
    expect(risk.getByText('Critical: Nobody is assigned.').elements()).toHaveLength(10)
  })

  it('fills a slot from the player side: Place <name> at…, natural first', async () => {
    await chart()
    focus('ST #1, empty')
    const row = named('option', 'Bob Baker, unassigned')
    ;(row.element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    const picker = page.getByRole('dialog', { name: 'Place Bob Baker at…' })
    await expect.element(picker).toBeVisible()
    expect(picker.getByRole('option').elements()[0].textContent).toContain('ST #1')
    await userEvent.keyboard('{Enter}')

    await expect.element(announced()).toHaveTextContent('Bob Baker placed at ST #1.')
    expect(slotsAt('ST')).toEqual(['Bob Baker'])
    await expect.element(named('option', 'Bob Baker, ST #1')).toHaveFocus()
    // The best role pre-filled the striker's in-possession role.
    focus('ST #1, Bob Baker, 3 first team')
    await expect
      .element(page.getByRole('combobox', { name: 'In-possession role' }))
      .toHaveValue('Poacher')
  })

  it('inserts, reorders with Alt+arrows and takes out with Delete, announcing each', async () => {
    await chart()
    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}{Enter}')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    focus('AMC #1, Alan Able, 3 first team')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect
      .element(announced())
      .toHaveTextContent('Bob Baker placed at AMC #1. Alan Able moved down one.')
    expect(slotsAt('AMC')).toEqual(['Bob Baker', 'Alan Able'])

    focus('AMC #2, Alan Able, 3 first team')
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}')
    await expect.element(announced()).toHaveTextContent('Alan Able now AMC #1, Bob Baker #2.')
    expect(slotsAt('AMC')).toEqual(['Alan Able', 'Bob Baker'])

    focus('AMC #1, Alan Able, 3 first team')
    await userEvent.keyboard('{Delete}')
    await expect
      .element(announced())
      .toHaveTextContent(
        'Alan Able taken out of AMC #1. Bob Baker moved up one. Now unassigned — still in the squad.',
      )
    expect(slotsAt('AMC')).toEqual(['Bob Baker'])
    expect(doc().players.map((p) => p.name)).toContain('Alan Able')
  })

  it('says a player placed on their own slot was already there, writing nothing', async () => {
    await chart()
    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}{Enter}')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    await drain()
    focus('AMC #1, Alan Able, 3 first team')
    await userEvent.keyboard('{Enter}{Enter}')
    await expect.element(announced()).toHaveTextContent('Alan Able was already at AMC #1.')
    expect(store.sent).toHaveLength(0)
  })

  it('announces nothing for a refused operation, and says why', async () => {
    await chart()
    focus('AMC #1, empty')
    await userEvent.keyboard('{Enter}{Enter}')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    activeSave.reloading = true
    focus('AMC #1, Alan Able, 3 first team')
    await userEvent.keyboard('{Delete}')
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
  })

  it('sets the focused position’s roles and depth', async () => {
    await chart()
    focus('AMR #1, empty')
    await expect.element(page.getByRole('heading', { name: /AMR/ })).toBeVisible()
    await userEvent.click(page.getByRole('combobox', { name: 'Out-of-possession role' }))
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() =>
      expect(
        doc().formation_positions.find(
          (fp) => fp.slot_code === 'AMR' && fp.formation_id === club().active_formation_id,
        )!.out_of_possession_role,
      ).toBe('Inside Outlet Winger'),
    )
    await userEvent.click(page.getByRole('button', { name: 'More slots' }))
    await expect.element(cell('AMR #3, empty')).toBeVisible()
    await expect.element(announced()).toHaveTextContent('AMR now has 3 slots.')
  })

  /** An element's centre, in client coordinates. */
  function centre(element: Element) {
    const box = element.getBoundingClientRect()
    return { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
  }

  const pointer = (type: string, on: EventTarget, at: object) =>
    on.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        ...at,
      }),
    )

  /** Press on `from` and move onto `to` (or just off `from`), not yet dropping. */
  async function carry(from: Element, to: Element | null) {
    const start = centre(from)
    pointer('pointerdown', from, start)
    pointer('pointermove', window, to === null ? { clientX: 0, clientY: 0 } : centre(to))
    await expect.element(page.getByTestId('drag-label')).toBeVisible()
    return page.getByTestId('drag-label')
  }

  /** Drop where the pointer is, and the click a real browser sends after. */
  function release(from: Element, on: Element) {
    pointer('pointerup', window, centre(on))
    ;(from as HTMLElement).click()
  }

  const row = (name: string) => named('option', name).element()
  const squadList = () => page.getByRole('listbox', { name: 'Squad' }).element()

  it('drags a squad row onto a slot, a real drag through the browser', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), cell('AMC #1, empty'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
    // The click after the drag opened no picker.
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
  })

  it('labels the drag with what the drop will do, then inserts and announces it', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), cell('AMC #1, empty'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    const bob = row('Bob Baker, unassigned')
    const label = await carry(bob, null)
    await expect.element(label).toHaveTextContent('Bob Baker')
    const target = cell('AMC #1, Alan Able, 3 first team').element()
    pointer('pointermove', window, centre(target))
    await expect
      .element(label)
      .toHaveTextContent('Bob Baker placed at AMC #1. Alan Able moved down one.')
    release(bob, target)
    await expect
      .element(announced())
      .toHaveTextContent('Bob Baker placed at AMC #1. Alan Able moved down one.')
    expect(slotsAt('AMC')).toEqual(['Bob Baker', 'Alan Able'])
    expect(page.getByTestId('drag-label').elements()).toHaveLength(0)
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
  })

  it('copies a slotted player to another position and reorders within one, focus following', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), cell('AMC #1, empty'))
    await userEvent.dragAndDrop(named('option', 'Bob Baker, unassigned'), cell('AMC #2, empty'))
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at AMC #2.')
    // A squad row keeps focus, as its picker gives it back.
    await expect.element(named('option', 'Bob Baker, AMC #2')).toHaveFocus()

    await userEvent.dragAndDrop(
      cell('AMC #2, Bob Baker, 3 first team, out of position'),
      cell('ST #1, empty'),
    )
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at ST #1.')
    expect(slotsAt('ST')).toEqual(['Bob Baker'])
    expect(slotsAt('AMC')).toEqual(['Alan Able', 'Bob Baker'])
    await expect.element(cell('ST #1, Bob Baker, 3 first team')).toHaveFocus()

    await userEvent.dragAndDrop(
      cell('AMC #2, Bob Baker, 3 first team, out of position'),
      cell('AMC #1, Alan Able, 3 first team'),
    )
    await expect
      .element(announced())
      .toHaveTextContent(
        'Bob Baker was already in AMC, so this reorders them. Bob Baker now AMC #1, Alan Able #2.',
      )
    expect(slotsAt('AMC')).toEqual(['Bob Baker', 'Alan Able'])
    // Focus follows the player to their new rank, as Alt+← would.
    await expect.element(cell('AMC #1, Bob Baker, 3 first team, out of position')).toHaveFocus()
  })

  it('makes no edit for a refused drop, and says why', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), cell('AMC #1, empty'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    activeSave.reloading = true
    await userEvent.dragAndDrop(cell('AMC #1, Alan Able, 3 first team'), cell('ST #1, empty'))
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')
    expect(slotsAt('ST')).toEqual([])
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
  })

  it('takes a slotted player out on a drop on the squad list, and ignores a row dropped back', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), cell('AMC #1, empty'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    await drain()

    const alan = row('Alan Able, AMC #1')
    const label = await carry(alan, squadList())
    await expect.element(label).toHaveTextContent('Alan Able')
    release(alan, squadList())
    expect(store.sent).toHaveLength(0)

    const slot = cell('AMC #1, Alan Able, 3 first team').element()
    await expect
      .element(await carry(slot, squadList()))
      .toHaveTextContent('Alan Able taken out of AMC #1. Now unassigned — still in the squad.')
    release(slot, squadList())
    await expect
      .element(announced())
      .toHaveTextContent('Alan Able taken out of AMC #1. Now unassigned — still in the squad.')
    expect(slotsAt('AMC')).toEqual([])
    expect(doc().players.map((p) => p.name)).toContain('Alan Able')
  })

  it('creates a missed player straight into the slot', async () => {
    await chart()
    focus('DCL #1, empty')
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('Gabriel')
    await userEvent.click(page.getByRole('option', { name: /Create "Gabriel"/ }))
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await userEvent.keyboard('27')
    await userEvent.click(page.getByRole('slider', { name: /Current ability/ }))
    await userEvent.keyboard('4')
    await userEvent.click(page.getByRole('slider', { name: /Potential/ }).first())
    await userEvent.keyboard('4{Enter}')

    await expect.element(announced()).toHaveTextContent('Gabriel placed at DCL #1.')
    expect(slotsAt('DCL')).toEqual(['Gabriel'])
    expect(doc().player_positions.filter((p) => p.player_id === idOf('Gabriel'))).toEqual([
      { player_id: idOf('Gabriel'), slot_code: 'DC' },
    ])
    // A new player's foreign status is unknown until it is answered.
    await expect
      .element(cell('DCL #1, Gabriel, 4 first team, registered, and foreign status is unknown'))
      .toHaveFocus()
  })
})

describe('changing shape', () => {
  const dialog = () => page.getByRole('dialog')
  const announced = () => page.getByTestId('announcer')
  const chosen = () =>
    page
      .getByRole('gridcell', { selected: true })
      .elements()
      .map((el) => (el as HTMLElement).dataset.code)
  const open = () => activeSave.activeFormation!
  const at = (code: string) =>
    doc().formation_positions.find((p) => p.formation_id === open().id && p.slot_code === code)
  const namesAt = (code: string) =>
    doc()
      .depth_slots.filter((s) => s.formation_position_id === at(code)!.id)
      .sort((a, b) => a.rank - b.rank)
      .map((s) => doc().players.find((p) => p.id === s.player_id)!.name)

  /** A 4-2-3-1 open: Bob Baker at DML, Alan Able at AMC and GK. */
  async function chart() {
    await given('4-2-3-1')
    const [alan, bob] = doc().players
    activeSave.edit(
      (
        [
          ['DML', bob],
          ['AMC', alan],
          ['GK', alan],
        ] as const
      ).map(([code, player]) => ({
        op: 'create' as const,
        entity: 'depth_slot' as const,
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: at(code)!.id,
          player_id: player.id,
          rank: 1,
        }),
      })),
    )
    await drain()
    render(Page)
    await named('button', 'Change shape…').click()
  }

  it('opens the grid pre-filled with the current eleven, and no Name', async () => {
    await chart()
    await expect.element(dialog()).toHaveAccessibleName('Change shape')
    expect(chosen().sort()).toEqual('GK DL DCL DCR DR DML DMR AML AMC AMR ST'.split(' ').sort())
    expect(page.getByLabelText('Name', { exact: true }).elements()).toHaveLength(0)
    await expect.element(named('button', 'Change shape')).toBeDisabled()
  })

  it('pairs the removed codes with players, greys taken codes, and names who goes to Nobody', async () => {
    await chart()
    await named('button', '4-3-3 (holding DM)').click()
    expect(chosen().sort()).toEqual('GK DL DCL DCR DR DM MCL MCR AML AMR ST'.split(' ').sort())
    await named('button', 'Next: move players').click()

    await expect.element(dialog()).toHaveAccessibleName('Move players')
    const dml = page.getByRole('combobox', { name: 'DML (Bob Baker)' })
    const amc = page.getByRole('combobox', { name: 'AMC (Alan Able)' })
    await expect.element(dml).toHaveFocus()
    await expect.element(dml).toHaveValue('DM')
    await expect.element(amc).toHaveValue('MCL')
    // DMR had nobody, so it has no row.
    expect(dialog().getByRole('combobox').elements()).toHaveLength(2)

    await userEvent.keyboard('{ArrowDown}')
    await expect
      .element(page.getByRole('option', { name: /^MCL/ }))
      .toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')

    await amc.click()
    await userEvent.keyboard('nobody{Enter}')
    await expect
      .element(page.getByRole('dialog').getByRole('status'))
      .toHaveTextContent('Alan Able comes off AMC and stays on the chart elsewhere.')
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(tabNames()).toEqual(['4-2-3-1'])
    expect(at('AMC')).toBeUndefined()
    expect(namesAt('DM')).toEqual(['Bob Baker'])
    expect(namesAt('MCL')).toEqual([])
    expect(namesAt('GK')).toEqual(['Alan Able'])
    await expect
      .element(announced())
      .toHaveTextContent('Alan Able comes off AMC and stays on the chart elsewhere.')
    await drain()
    expect(store.sent).toEqual([])
  })

  it('moves one position’s players to the code picked for them', async () => {
    await chart()
    await page.getByRole('gridcell', { name: /^AMC,/ }).click()
    await page.getByRole('gridcell', { name: /^AMCR,/ }).click()
    await named('button', 'Next: move players').click()

    await expect
      .element(dialog())
      .toHaveAccessibleDescription(
        'Pick where the players on the position leaving the shape go. They keep their order.',
      )
    const amc = dialog().getByRole('combobox', { name: 'AMC (Alan Able)' })
    await amc.click()
    await userEvent.keyboard('nobody{Enter}')
    await amc.click()
    await userEvent.keyboard('amcr{Enter}')
    await expect.element(amc).toHaveValue('AMCR')
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(namesAt('AMCR')).toEqual(['Alan Able'])
  })

  it('stays open, changes nothing and announces nothing when the change is refused', async () => {
    await chart()
    await page.getByRole('gridcell', { name: /^AML,/ }).click()
    await page.getByRole('gridcell', { name: /^ML,/ }).click()

    activeSave.reloading = true
    await named('button', 'Change shape').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('The save is reloading. Save again in a moment.')
    expect(at('AML')).toBeDefined()
    await expect.element(announced()).toHaveTextContent('')
  })

  it('goes back to the grid from Move players', async () => {
    await chart()
    await named('button', '4-3-3 (holding DM)').click()
    await named('button', 'Next: move players').click()
    await named('button', 'Back').click()
    await expect.element(dialog()).toHaveAccessibleName('Change shape')
    expect(chosen()).toContain('DM')
  })

  it('changes straight away when no removed code has players', async () => {
    await chart()
    // AML is empty, so moving it to ML displaces nobody.
    await page.getByRole('gridcell', { name: /^AML,/ }).click()
    await page.getByRole('gridcell', { name: /^ML,/ }).click()
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(at('AML')).toBeUndefined()
    expect(at('ML')).toBeDefined()
    expect(namesAt('DML')).toEqual(['Bob Baker'])
    await expect.element(announced()).toHaveTextContent('4-2-3-1 has its new shape.')
  })
})
