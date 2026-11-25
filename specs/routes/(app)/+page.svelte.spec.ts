// The depth chart screen (ADR 0029, with ADR 0019 §§6–9): its formation tabs,
// the pitch, the position panel and the drags, over the one active save,
// booted on a scripted store so every edit goes through the real queue.
import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import { openGridOnArrival } from '#lib/shell/arrival.ts'
import { addFormation } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { MAX_DEPTH } from '#lib/depth-chart/place.ts'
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
/** The formations' tabs, without the trailing "+". */
const tabNames = () =>
  page
    .getByRole('tab')
    .elements()
    .filter((el) => el.getAttribute('aria-label') !== 'Add a formation')
    .map((el) => el.textContent.trim())
/** The pitch's cards' slot codes, in the order a screen reader meets them. */
const cardCodes = () =>
  page
    .getByRole('group', { name: 'Depth chart' })
    .getByRole('button')
    .elements()
    .map((el) => el.querySelector('[data-slot="slot-chip"]')!.textContent.trim())
const activeName = () => activeSave.activeFormation?.name
const gridDialog = () => page.getByRole('dialog', { name: 'New formation' })

describe('a club with no formation', () => {
  it('asks for a shape: the ten presets and Custom…', async () => {
    render(Page)

    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    // The bare pitch is drawn under it, with no cards and no panel.
    expect(document.querySelector('[data-slot="pitch"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="position-card"]')).toBeNull()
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
    // The pitch reads attack first, each line left to right.
    expect(cardCodes()).toEqual('ST AML AMC AMR DML DMR DL DCL DCR DR GK'.split(' '))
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

  it('moves focus along the tabs with the arrows, and opens one on Enter or Space only', async () => {
    await given('4-4-2', '4-2-3-1', '3-4-3')
    render(Page)
    await tab('4-4-2').click()
    await drain()

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab('4-2-3-1')).toHaveFocus()
    expect(activeName()).toBe('4-4-2')
    expect(store.sent).toEqual([])
    await userEvent.keyboard('{Enter}')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('aria-selected', 'true')
    expect(activeName()).toBe('4-2-3-1')

    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    // The "+" is last in the arrow order.
    await expect.element(named('tab', 'Add a formation')).toHaveFocus()
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(tab('3-4-3')).toHaveFocus()
    await userEvent.keyboard(' ')
    expect(activeName()).toBe('3-4-3')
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
    // With none open, bits-ui's Tabs leave every tab reachable.
    await expect.element(tab('4-4-2')).toHaveAttribute('tabindex', '0')
    await expect.element(tab('4-2-3-1')).toHaveAttribute('tabindex', '0')
  })

  it('appends a formation from "+", opens it and makes it active', async () => {
    await given('4-4-2')
    render(Page)

    await named('tab', 'Add a formation').click()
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
  // Wide enough for the squad list to sit beside the pitch, so a drag's source
  // and target are on screen together.
  beforeEach(() => page.viewport(1440, 1100))
  const pitch = () => page.getByRole('group', { name: 'Depth chart' })
  /** The position card for a slot code. */
  const card = (code: string) => pitch().getByRole('button', { name: new RegExp(`^${code} `) })
  const cardEl = (code: string) => card(code).element() as HTMLElement
  const panel = () => page.getByRole('region', { name: / · / })
  const announced = () => page.getByTestId('announcer')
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
    await expect.element(pitch()).toBeVisible()
  }

  /** The store reloads what the screen shows, so put the squad back after the test. */
  function keepSquad() {
    const { players, player_positions } = doc()
    onTestFinished(() => {
      // Slots first: none may point at a player the squad no longer has.
      doc().depth_slots = []
      doc().players = players
      doc().player_positions = player_positions
    })
  }

  /** Add the player whose name starts `name` at the panel's next rank, from the whole squad. */
  async function add(name: string) {
    const whole = panel().getByRole('button', { name: 'Show the whole squad' })
    if (whole.query()) {
      await whole.click()
    }
    await panel()
      .getByRole('button', { name: new RegExp(`^Add as #\\d+, ${name}`) })
      .click()
  }

  it('selects the first finding’s position on open, the first in sort order', async () => {
    await chart()

    await expect.element(card('GK')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(card('ST')).toHaveAttribute('aria-pressed', 'false')
    await expect.element(panel()).toHaveAccessibleName('GK · Goalkeeper')
  })

  it('selects the first position in sort order when there are no findings', async () => {
    keepSquad()
    await given('4-2-3-1')
    // Two like-for-like 24-year-olds in every position: no risk anywhere.
    const pair = ['Cover One', 'Cover Two'].map((name) =>
      ENTITY_SCHEMAS.player.parse({
        id: crypto.randomUUID(),
        club_id: club().id,
        name,
        age: 24,
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4,
      }),
    )
    const positions = doc().formation_positions.filter(
      (fp) => fp.formation_id === club().active_formation_id,
    )
    activeSave.edit([
      ...pair.map((row) => ({
        op: 'create' as const,
        entity: 'player' as const,
        row,
        positions: [],
      })),
      ...positions.flatMap((fp) =>
        pair.map((player, index) => ({
          op: 'create' as const,
          entity: 'depth_slot' as const,
          row: ENTITY_SCHEMAS.depth_slot.parse({
            id: crypto.randomUUID(),
            formation_position_id: fp.id,
            player_id: player.id,
            rank: index + 1,
          }),
        })),
      ),
    ])
    render(Page)

    await expect.element(page.getByText('No depth risks in this formation.')).toBeVisible()
    await expect.element(card('GK')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(panel()).toHaveAccessibleName('GK · Goalkeeper')
  })

  it('is one Tab stop: arrows move by where cards sit, Enter selects, Delete does nothing', async () => {
    await chart()
    const tabbable = pitch()
      .getByRole('button')
      .elements()
      .filter((el) => el.getAttribute('tabindex') === '0')
    expect(tabbable).toEqual([cardEl('GK')])

    cardEl('GK').focus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(card('DCL')).toHaveFocus()
    await expect.element(card('DCL')).toHaveAttribute('tabindex', '0')
    await expect.element(card('GK')).toHaveAttribute('tabindex', '-1')
    await userEvent.keyboard('{ArrowUp}{ArrowRight}')
    await expect.element(card('DMR')).toHaveFocus()
    // Moving focus selects nothing.
    await expect.element(card('GK')).toHaveAttribute('aria-pressed', 'true')

    await userEvent.keyboard('{Enter}')
    await expect.element(card('DMR')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(panel()).toHaveAccessibleName('DMR · Defensive Midfield')

    await drain()
    await userEvent.keyboard('{Delete}{Backspace}')
    expect(store.sent).toEqual([])
    await expect.element(card('DMR')).toHaveFocus()
  })

  it('selects a finding’s position, moving focus to its card', async () => {
    await chart()

    await page.getByRole('button', { name: /AMC Nobody is assigned/ }).click()

    await expect.element(card('AMC')).toHaveFocus()
    await expect.element(card('AMC')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(card('AMC')).toHaveAttribute('tabindex', '0')
    await expect.element(panel()).toHaveAccessibleName('AMC · Attacking Midfield')
  })

  it('adds, moves and removes players and ranks in the panel, announcing each', async () => {
    await chart()
    await card('AMC').click()

    await add('Alan')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    await expect
      .element(panel().getByRole('button', { name: 'Remove Alan Able from AMC' }))
      .toHaveFocus()
    await add('Bob')
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at AMC #2.')
    expect(slotsAt('AMC')).toEqual(['Alan Able', 'Bob Baker'])
    // Full: no Add as, and no − Rank, which would push someone off.
    await expect
      .element(panel().getByText('Depth is full. Remove a player, or add a backup spot.'))
      .toBeVisible()
    await expect
      .element(panel().getByRole('button', { name: /^− Remove empty spot/ }))
      .toBeDisabled()

    await panel().getByRole('button', { name: 'Move up, Bob Baker to #1' }).click()
    await expect.element(announced()).toHaveTextContent('Bob Baker now AMC #1, Alan Able #2.')
    expect(slotsAt('AMC')).toEqual(['Bob Baker', 'Alan Able'])
    // Move up is disabled at #1, so focus stays with Bob on Move down.
    await expect
      .element(panel().getByRole('button', { name: 'Move down, Bob Baker to #2' }))
      .toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect.element(announced()).toHaveTextContent('Bob Baker now AMC #2, Alan Able #1.')
    // Move down is disabled at the last rank, so focus stays with Bob on Move up.
    await expect
      .element(panel().getByRole('button', { name: 'Move up, Bob Baker to #1' }))
      .toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(slotsAt('AMC')).toEqual(['Bob Baker', 'Alan Able'])

    await panel().getByRole('button', { name: 'Remove Bob Baker from AMC' }).click()
    await expect
      .element(announced())
      .toHaveTextContent(
        'Bob Baker taken out of AMC #1. Alan Able moved up one. Now unassigned — still in the squad.',
      )
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
    expect(doc().players.map((p) => p.name)).toContain('Bob Baker')
    await expect
      .element(panel().getByRole('button', { name: 'Remove Alan Able from AMC' }))
      .toHaveFocus()
    await panel().getByRole('button', { name: 'Remove Alan Able from AMC' }).click()
    await expect.element(panel().getByText('Nobody assigned').first()).toBeVisible()
    expect(document.activeElement?.id).toBe('panel-1-empty')

    await panel().getByRole('button', { name: '+ Add a backup spot at AMC, now 2 spots' }).click()
    await expect.element(announced()).toHaveTextContent('AMC now has 3 slots.')
    await panel().getByRole('button', { name: '− Remove empty spot at AMC, now 3 spots' }).click()
    await expect.element(announced()).toHaveTextContent('AMC now has 2 slots.')
    await expect.element(panel().getByText('2 spots: first choice + 1 backup')).toBeVisible()
    await panel().getByRole('button', { name: '− Remove empty spot at AMC, now 2 spots' }).click()
    await expect.element(panel().getByText('1 spot: first choice only')).toBeVisible()
  })

  it('disables + Add a backup spot at the most ranks a position can have', async () => {
    await chart()
    await card('AMC').click()
    for (let depth = 2; depth < MAX_DEPTH; depth++) {
      await panel()
        .getByRole('button', { name: `+ Add a backup spot at AMC, now ${depth} spots` })
        .click()
    }
    await expect
      .element(panel().getByText(`${MAX_DEPTH} spots: first choice + ${MAX_DEPTH - 1} backups`))
      .toBeVisible()
    await expect
      .element(panel().getByRole('button', { name: /^\+ Add a backup spot/ }))
      .toBeDisabled()
  })

  it('offers the whole squad on request, marking who is out of position and where they sit', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Bob Baker, unassigned'), card('ST'))
    await card('AMC').click()
    const list = panel().getByRole('region', { name: 'Also natural at AMC' })
    expect(list.getByRole('button', { name: /^Add as #\d+, Bob Baker/ }).query()).toBeNull()

    await list.getByRole('button', { name: 'Show the whole squad' }).click()

    const whole = panel().getByRole('region', { name: 'Add from the squad' })
    await expect.element(whole.getByText('ST (C) (not natural here) · ST #1')).toBeVisible()
    await whole.getByRole('button', { name: 'Natural players only' }).click()
    await expect.element(list).toBeVisible()
  })

  it('adds a natural player as the next rank from Also natural at', async () => {
    await chart()
    await card('AMC').click()
    const natural = panel().getByRole('region', { name: 'Also natural at AMC' })
    await expect.element(natural).toBeVisible()

    await natural.getByRole('button', { name: 'Add as #1, Alan Able at AMC' }).click()

    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
    await expect
      .element(
        natural.getByText(
          'Nobody else in the squad is natural at AMC. Show the whole squad to add someone out of position.',
        ),
      )
      .toBeVisible()
  })

  it('reads the selected position’s findings in the panel', async () => {
    keepSquad()
    await chart()
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...doc().players[0], age: 31 } }])
    await card('AMC').click()
    await add('Alan')

    // Alone and 31: no backup, and no successor.
    await expect.element(panel().getByText(/Warning: No backup for Alan Able\./)).toBeVisible()
    await expect.element(panel().getByText(/Warning: Alan Able is 31/)).toBeVisible()
  })

  it('flags an also-natural player, and offers no Add as when every rank is filled', async () => {
    keepSquad()
    await chart()
    activeSave.edit([
      { op: 'update', entity: 'player', row: { ...doc().players[0], nationality: 'GB-ENG' } },
    ])
    await card('AMC').click()
    const natural = panel().getByRole('region', { name: 'Also natural at AMC' })
    await expect.element(natural.getByRole('img', { name: 'England' })).toBeVisible()
    await natural.getByRole('button', { name: 'Add as #1, Alan Able at AMC' }).click()
    const ranks = panel().getByRole('region', { name: 'Depth' })
    await expect.element(ranks.getByRole('img', { name: 'England' })).toBeVisible()
    await panel().getByRole('button', { name: 'Remove Alan Able from AMC' }).click()

    // Fill AMC to the most ranks with other players: nowhere left for Alan.
    const amc = doc().formation_positions.find(
      (fp) => fp.slot_code === 'AMC' && fp.formation_id === club().active_formation_id,
    )!
    const fillers = Array.from({ length: MAX_DEPTH }, (_, index) =>
      ENTITY_SCHEMAS.player.parse({
        id: crypto.randomUUID(),
        club_id: club().id,
        name: `Filler ${index + 1}`,
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4,
      }),
    )
    activeSave.edit([
      { op: 'update', entity: 'formation_position', row: { ...amc, depth: MAX_DEPTH } },
      ...fillers.map((row) => ({
        op: 'create' as const,
        entity: 'player' as const,
        row,
        positions: [],
      })),
      ...fillers.map((player, index) => ({
        op: 'create' as const,
        entity: 'depth_slot' as const,
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: amc.id,
          player_id: player.id,
          rank: index + 1,
        }),
      })),
    ])

    await expect
      .element(panel().getByText('Depth is full. Remove a player to add another.'))
      .toBeVisible()
    await expect.element(natural.getByText('Alan Able')).toBeVisible()
    expect(natural.getByRole('button', { name: /^Add / }).query()).toBeNull()
  })

  it('shows the first choice, their tags and the worst finding on the card', async () => {
    await chart()
    activeSave.edit([
      { op: 'update', entity: 'player', row: { ...doc().players[0], counts_as_foreign: null } },
    ])
    await card('AMC').click()
    await add('Alan')

    const unknown = 'Registered, and foreign status is unknown'
    await expect.element(card('AMC').getByRole('img', { name: unknown })).toHaveTextContent('F?')
    const badge = card('AMC').getByRole('img', { name: 'Warning: No backup for Alan Able.' })
    await expect.element(badge).toHaveTextContent('!')
    await expect.element(card('ST').getByRole('img', { name: /^Critical/ })).toHaveTextContent('0')
    const row = page.getByRole('option', { name: /^Alan Able/ })
    await expect.element(row.getByRole('img', { name: unknown })).toBeVisible()

    await add('Bob')
    await expect
      .element(card('AMC').getByRole('img', { name: '2 deep, no issues' }))
      .toHaveTextContent('2')
  })

  it('shows the open tab’s depth risk, one row per finding, as the chart changes', async () => {
    await chart()
    const risk = page.getByRole('region', { name: 'Depth risk' })
    await expect.element(risk.getByText('11 findings')).toBeVisible()

    await card('AMC').click()
    await add('Alan')

    await expect
      .element(risk.getByRole('button', { name: /AMC No backup for Alan Able/ }))
      .toBeVisible()
    expect(risk.getByRole('button', { name: /Nobody is assigned/ }).elements()).toHaveLength(10)
  })

  it('fills a slot from the player side: Place <name> at…, natural first', async () => {
    await chart()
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
    await card('ST').click()
    await expect
      .element(panel().getByRole('combobox', { name: 'In possession' }))
      .toHaveValue('Poacher')
  })

  it('sets the selected position’s roles', async () => {
    await chart()
    await card('AMR').click()
    await userEvent.click(panel().getByRole('combobox', { name: 'Out of possession' }))
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() =>
      expect(
        doc().formation_positions.find(
          (fp) => fp.slot_code === 'AMR' && fp.formation_id === club().active_formation_id,
        )!.out_of_possession_role,
      ).toBe('Inside Outlet Winger'),
    )
    await userEvent.click(panel().getByRole('combobox', { name: 'In possession' }))
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() =>
      expect(
        doc().formation_positions.find(
          (fp) => fp.slot_code === 'AMR' && fp.formation_id === club().active_formation_id,
        )!.in_possession_role,
      ).not.toBeNull(),
    )
  })

  it('says a player placed on their own slot was already there, writing nothing', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Bob Baker, unassigned'), card('ST'))
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at ST #1.')
    await drain()

    await userEvent.dragAndDrop(named('option', 'Bob Baker, ST #1'), card('ST'))

    await expect.element(announced()).toHaveTextContent('Bob Baker was already at ST #1.')
    expect(store.sent).toEqual([])
  })

  it('announces nothing for a refused operation, and says why', async () => {
    await chart()
    await card('AMC').click()
    await add('Alan')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    activeSave.reloading = true
    await panel().getByRole('button', { name: 'Remove Alan Able from AMC' }).click()
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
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
    // Off every target: the title, never a card wherever the page has scrolled.
    const off = page.getByRole('heading', { name: 'Depth chart', level: 1 }).element()
    pointer('pointermove', window, centre(to ?? off))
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

  it('drags a squad row onto a card, placing at #1, a real drag through the browser', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), card('AMC'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    expect(slotsAt('AMC')).toEqual(['Alan Able'])
    // The click after the drag opened no picker and selected nothing.
    expect(page.getByRole('dialog').elements()).toHaveLength(0)
    await expect.element(card('GK')).toHaveAttribute('aria-pressed', 'true')
  })

  it('labels the drag with what the drop will do, then inserts at #1 and announces it', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), card('AMC'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    const bob = row('Bob Baker, unassigned')
    const label = await carry(bob, null)
    await expect.element(label).toHaveTextContent('Bob Baker')
    const target = cardEl('AMC')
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

  it('copies a card’s first choice to another card, focus following', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Bob Baker, unassigned'), card('AMC'))
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at AMC #1.')
    // A squad row keeps focus, as its picker gives it back.
    await expect.element(named('option', 'Bob Baker, AMC #1')).toHaveFocus()

    await userEvent.dragAndDrop(card('AMC'), card('ST'))
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at ST #1.')
    expect(slotsAt('ST')).toEqual(['Bob Baker'])
    expect(slotsAt('AMC')).toEqual(['Bob Baker'])
    await expect.element(card('ST')).toHaveFocus()
  })

  it('makes no edit for a refused drop, and says why', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), card('AMC'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    activeSave.reloading = true
    await userEvent.dragAndDrop(card('AMC'), card('ST'))
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The save is reloading. Try again in a moment.')
    expect(slotsAt('ST')).toEqual([])
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
  })

  it('takes a card’s player out on a drop on the squad list, and ignores a row dropped back', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Alan Able, unassigned'), card('AMC'))
    await expect.element(announced()).toHaveTextContent('Alan Able placed at AMC #1.')
    await drain()

    const alan = row('Alan Able, AMC #1')
    const label = await carry(alan, squadList())
    await expect.element(label).toHaveTextContent('Alan Able')
    release(alan, squadList())
    expect(store.sent).toHaveLength(0)

    const amc = cardEl('AMC')
    await expect
      .element(await carry(amc, squadList()))
      .toHaveTextContent('Alan Able taken out of AMC #1. Now unassigned — still in the squad.')
    release(amc, squadList())
    await expect
      .element(announced())
      .toHaveTextContent('Alan Able taken out of AMC #1. Now unassigned — still in the squad.')
    expect(slotsAt('AMC')).toEqual([])
    expect(doc().players.map((p) => p.name)).toContain('Alan Able')
  })

  it('draws eleven empty cards and the Empty card for an empty squad', async () => {
    keepSquad()
    doc().players = []
    doc().player_positions = []
    await given('4-2-3-1')
    render(Page)

    await expect.element(pitch()).toBeVisible()
    expect(pitch().getByText('Nobody assigned').elements()).toHaveLength(11)
    await expect.element(page.getByText('Nobody is in the squad yet')).toBeVisible()
    await expect.element(named('link', 'Import players…')).toHaveAttribute('href', '/import')
    expect(page.getByRole('region', { name: 'Depth risk' }).query()).toBeNull()

    // The first player, added from here, joins the club and the squad list.
    await named('button', 'Add a player…').click()
    await userEvent.keyboard('Gabriel')
    await userEvent.click(page.getByRole('option', { name: /Create "Gabriel"/ }))
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await userEvent.keyboard('27')
    await userEvent.click(page.getByRole('slider', { name: /Current ability/ }))
    await userEvent.keyboard('4')
    await userEvent.click(page.getByRole('slider', { name: /Potential/ }).first())
    await userEvent.keyboard('4')
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}{Enter}')

    await expect.element(page.getByRole('option', { name: /^Gabriel, unassigned/ })).toBeVisible()
    expect(doc().players.find((p) => p.name === 'Gabriel')!.club_id).toBe(club().id)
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
