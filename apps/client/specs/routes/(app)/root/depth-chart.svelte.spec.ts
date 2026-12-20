import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vite-plus/test'
import {
  club,
  doc,
  drain,
  getActiveNames,
  given,
  resetDoc,
  resetStore,
} from '#specs/fixtures/(app)/+page/utils.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { shared } from '../../../utils/mocks.ts'
import { page, userEvent } from 'vite-plus/test/browser'
import { named } from '#specs/lib/players/testing/named.ts'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { MAX_DEPTH } from '#lib/depth-chart/place.ts'
import '../../../../src/routes/layout.css'

const store: ScriptedStore = shared.store

beforeEach(resetDoc(activeSave))

afterEach(resetStore(store))

const pitch = () => page.getByRole('group', { name: 'Depth chart' })
/** The position card for a slot code. */
const card = (code: string) => pitch().getByRole('button', { name: new RegExp(`^${code} `) })
const cardEl = (code: string) => card(code).element() as HTMLElement
const panel = () => page.getByRole('region', { name: / · / })
const announced = () => page.getByTestId('announcer')
const slotsAt = (code: string) => {
  const position = doc(activeSave).formation_positions.find(
    (fp) => fp.slot_code === code && fp.formation_id === club(activeSave).active_formation_id,
  )!
  return getActiveNames(activeSave, (s) => s.formation_position_id === position.id)
}

/**
 * A 4-2-3-1 open, Alan Able a natural AMC and Bob Baker a natural ST. Neither
 * is foreign, so neither carries a registration tag.
 */
const chart = async () => {
  activeSave.edit([
    {
      op: 'update',
      entity: 'player',
      row: { ...doc(activeSave).players[0], counts_as_foreign: false },
      positions: ['AMC'],
    },
    {
      op: 'update',
      entity: 'player',
      row: { ...doc(activeSave).players[1], best_role: 'Poacher', counts_as_foreign: false },
      positions: ['ST'],
    },
  ])
  await given(store, activeSave, '4-2-3-1')
  await render(Page)
  await expect.element(pitch()).toBeVisible()
}

/** The store reloads what the screen shows, so put the squad back after the test. */
const keepSquad = () => {
  const { players, player_positions } = doc(activeSave)
  onTestFinished(() => {
    // Slots first: none may point at a player the squad no longer has.
    doc(activeSave).depth_slots = []
    doc(activeSave).players = players
    doc(activeSave).player_positions = player_positions
  })
}

/** Add the player whose name starts `name` at the panel's next rank, from the whole squad. */
const add = async (name: string) => {
  const whole = panel().getByRole('button', { name: 'Show the whole squad' })
  if (whole.query()) {
    await whole.click()
  }
  await panel()
    .getByRole('button', { name: new RegExp(`^Add as #\\d+, ${name}`) })
    .click()
}

describe('the depth chart', () => {
  // Wide enough for the squad list to sit beside the pitch, so a drag's source
  // and target are on screen together.
  beforeEach(() => page.viewport(1440, 1100))

  it('selects the first finding’s position on open, the first in sort order', async () => {
    await chart()

    await expect.element(card('GK')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(card('ST')).toHaveAttribute('aria-pressed', 'false')
    await expect.element(panel()).toHaveAccessibleName('GK · Goalkeeper')
  })

  it('selects the first position in sort order when there are no findings', async () => {
    keepSquad()
    await given(store, activeSave, '4-2-3-1')
    // Two like-for-like 24-year-olds in every position: no risk anywhere.
    const pair = ['Cover One', 'Cover Two'].map((name) =>
      ENTITY_SCHEMAS.player.parse({
        id: crypto.randomUUID(),
        club_id: club(activeSave).id,
        name,
        age: 24,
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4,
      }),
    )
    const positions = doc(activeSave).formation_positions.filter(
      (fp) => fp.formation_id === club(activeSave).active_formation_id,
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
    await render(Page)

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
    await expect.element(panel()).toHaveAccessibleName('DMR · Right defensive midfielder')

    await drain(store)
    await userEvent.keyboard('{Delete}{Backspace}')
    expect(store.sent).toEqual([])
    await expect.element(card('DMR')).toHaveFocus()
  })

  it('selects a finding’s position, moving focus to its card', async () => {
    await chart()

    // The card shows the worst three until asked for the rest.
    await page.getByRole('button', { name: 'Show all 11' }).click()
    await page.getByRole('button', { name: /AMC Nobody is assigned/ }).click()

    await expect.element(card('AMC')).toHaveFocus()
    await expect.element(card('AMC')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(card('AMC')).toHaveAttribute('tabindex', '0')
    await expect.element(panel()).toHaveAccessibleName('AMC · Attacking midfielder')
  })

  it('heads the panel with the slot’s code and name, and how to move on', async () => {
    await chart()
    await card('DL').click()

    await expect.element(panel()).toHaveAccessibleName('DL · Left back')
    await expect
      .element(panel().getByText(/Arrow keys move between positions on the pitch\.$/))
      .toBeVisible()
    await expect.element(panel().getByText('Configured 2 deep')).toBeVisible()
    await expect
      .element(
        panel().getByText('Removing a player keeps them in the squad. The players below move up.'),
      )
      .toBeVisible()
    // Back to the pitch is for the phone, where the panel sits far below it.
    expect(panel().getByRole('button', { name: 'Back to the pitch' }).query()).toBeNull()
  })

  it('takes a phone back to the selected position on the pitch', async () => {
    await page.viewport(390, 844)
    await chart()
    await card('DL').click()

    await panel().getByRole('button', { name: 'Back to the pitch' }).click()
    await expect.element(card('DL')).toHaveFocus()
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
      .element(panel().getByText('Depth is full. Remove a player, or add a rank.'))
      .toBeVisible()
    await expect.element(panel().getByRole('button', { name: /^− Rank/ })).toBeDisabled()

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
    expect(doc(activeSave).players.map((p) => p.name)).toContain('Bob Baker')
    await expect
      .element(panel().getByRole('button', { name: 'Remove Alan Able from AMC' }))
      .toHaveFocus()
    await panel().getByRole('button', { name: 'Remove Alan Able from AMC' }).click()
    await expect.element(panel().getByText('Nobody assigned').first()).toBeVisible()
    expect(document.activeElement?.id).toBe('panel-1-empty')

    await panel().getByRole('button', { name: '+ Rank at AMC, now configured 2 deep' }).click()
    await expect.element(announced()).toHaveTextContent('AMC now has 3 slots.')
    await panel().getByRole('button', { name: '− Rank at AMC, now configured 3 deep' }).click()
    await expect.element(announced()).toHaveTextContent('AMC now has 2 slots.')
    await expect.element(panel().getByText('Configured 2 deep')).toBeVisible()
    await panel().getByRole('button', { name: '− Rank at AMC, now configured 2 deep' }).click()
    await expect.element(panel().getByText('Configured 1 deep')).toBeVisible()
  })

  it('disables + Rank at the most ranks a position can have', async () => {
    await chart()
    await card('AMC').click()
    for (let depth = 2; depth < MAX_DEPTH; depth++) {
      await panel()
        .getByRole('button', { name: `+ Rank at AMC, now configured ${depth} deep` })
        .click()
    }
    await expect.element(panel().getByText(`Configured ${MAX_DEPTH} deep`)).toBeVisible()
    await expect.element(panel().getByRole('button', { name: /^\+ Rank/ })).toBeDisabled()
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
    activeSave.edit([
      { op: 'update', entity: 'player', row: { ...doc(activeSave).players[0], age: 31 } },
    ])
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
      {
        op: 'update',
        entity: 'player',
        row: { ...doc(activeSave).players[0], nationality: 'GB-ENG' },
      },
    ])
    await card('AMC').click()
    const natural = panel().getByRole('region', { name: 'Also natural at AMC' })
    await expect.element(natural.getByRole('img', { name: 'England' })).toBeVisible()
    await natural.getByRole('button', { name: 'Add as #1, Alan Able at AMC' }).click()
    const ranks = panel().getByRole('region', { name: 'Depth' })
    await expect.element(ranks.getByRole('img', { name: 'England' })).toBeVisible()
    await panel().getByRole('button', { name: 'Remove Alan Able from AMC' }).click()

    // Fill AMC to the most ranks with other players: nowhere left for Alan.
    const amc = doc(activeSave).formation_positions.find(
      (fp) => fp.slot_code === 'AMC' && fp.formation_id === club(activeSave).active_formation_id,
    )!
    const fillers = Array.from({ length: MAX_DEPTH }, (_, index) =>
      ENTITY_SCHEMAS.player.parse({
        id: crypto.randomUUID(),
        club_id: club(activeSave).id,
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
      {
        op: 'update',
        entity: 'player',
        row: { ...doc(activeSave).players[0], counts_as_foreign: null },
      },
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
    await expect.element(risk.getByText(/^11 critical\. Select a finding/)).toBeVisible()
    // Below the pitch, as in Figma (FA 19).
    expect(
      pitch().element().compareDocumentPosition(risk.element()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(risk.getByRole('button', { name: /Nobody is assigned/ }).elements()).toHaveLength(3)
    await risk.getByRole('button', { name: 'Show all 11' }).click()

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
    const findPlayerPosition = () => {
      return doc(activeSave).formation_positions.find(
        (fp) => fp.slot_code === 'AMR' && fp.formation_id === club(activeSave).active_formation_id,
      )
    }
    await chart()
    await card('AMR').click()
    await userEvent.click(panel().getByRole('combobox', { name: 'Out of possession' }))
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => {
      const positions = findPlayerPosition()
      return expect(positions!.out_of_possession_role).toBe('Inside Outlet Winger')
    })
    await userEvent.click(panel().getByRole('combobox', { name: 'In possession' }))
    await userEvent.keyboard('{Enter}')
    await vi.waitFor(() => {
      const positions = findPlayerPosition()
      return expect(positions!.in_possession_role).not.toBeNull()
    })
  })

  it('says a player placed on their own slot was already there, writing nothing', async () => {
    await chart()
    await userEvent.dragAndDrop(named('option', 'Bob Baker, unassigned'), card('ST'))
    await expect.element(announced()).toHaveTextContent('Bob Baker placed at ST #1.')
    await drain(store)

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
    to?.scrollIntoView({ block: 'center' })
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
    await drain(store)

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
    expect(doc(activeSave).players.map((p) => p.name)).toContain('Alan Able')
  })

  it('draws eleven empty cards and the Empty card for an empty squad', async () => {
    keepSquad()
    doc(activeSave).players = []
    doc(activeSave).player_positions = []
    await given(store, activeSave, '4-2-3-1')
    await render(Page)

    await expect.element(pitch()).toBeVisible()
    expect(pitch().getByText('Nobody assigned').elements()).toHaveLength(11)
    await expect
      .element(page.getByRole('region', { name: 'Depth risk' }).getByText(/^No players yet/))
      .toBeVisible()
    await expect.element(named('link', 'Import players…')).toHaveAttribute('href', '/import')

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
    expect(doc(activeSave).players.find((p) => p.name === 'Gabriel')!.club_id).toBe(
      club(activeSave).id,
    )
  })
})
