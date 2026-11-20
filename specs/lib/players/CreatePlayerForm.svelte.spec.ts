// The one create form (ADR 0006) in real Chromium: the Tab run, Enter and Esc,
// the folded block, and refused saves.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { newDraft } from '#lib/players/draft.ts'
import Harness, { type FormEvents } from './testing/FormHarness.svelte'
import { named } from './testing/named.ts'

const ok = { ok: true } as const

function setUp(props: Partial<Omit<Parameters<typeof render>[1], 'events'>> = {}) {
  const events: FormEvents = { saved: [], backs: 0, escapesPast: 0, result: ok }
  render(Harness, { props: { events, ...props } })
  return events
}

const age = () => page.getByRole('spinbutton', { name: 'Age' })
const block = () => named('button', 'Contract & registration')
const save = () => named('button', 'Save player')
const expiry = () => named('button', 'Contract expiry')
const wage = () => page.getByRole('spinbutton', { name: 'Wage' })
const summary = (text: string) => page.getByText(text, { exact: true })
const draft = () => JSON.parse(page.getByTestId('draft').element().textContent!)

/** What has focus, named as a test would find it. */
function focused(): string {
  const element = document.activeElement as HTMLElement
  const labelled = element.getAttribute('aria-labelledby')
  const label =
    element.getAttribute('aria-label') ??
    (labelled ? document.getElementById(labelled)?.textContent : null) ??
    (element as HTMLInputElement).labels?.[0]?.textContent ??
    element.textContent
  return label!.trim()
}

/** Ratings and a position: what a player needs beyond a name. */
async function fillRequired() {
  await userEvent.click(named('slider', 'Current ability'))
  await userEvent.keyboard('3')
  await userEvent.click(named('slider', 'Potential'))
  await userEvent.keyboard('4')
  named('gridcell', 'DC, Centre-Back').element().focus()
  await userEvent.keyboard('{Shift>} {/Shift}')
}

describe('entry', () => {
  it('lands on Age with the name prefilled behind Shift+Tab', async () => {
    setUp()
    await expect.element(age()).toHaveFocus()
    await userEvent.tab({ shift: true })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
  })

  it('lands on Name when nothing was typed before Create', async () => {
    setUp({ name: '' })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  })

  it('reopens a kept draft with the newly typed name', async () => {
    setUp({ kept: { ...newDraft({ name: 'Marc' }), age: 24 }, name: 'Marc Guéhi' })
    await expect.element(age()).toHaveValue(24)
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
  })

  it('keeps a kept draft’s name when reopened with none typed', async () => {
    setUp({ kept: { ...newDraft({ name: 'Marc' }), age: 24 }, name: '' })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc')
    await expect.element(age()).toHaveValue(24)
  })

  it('folds the contract section in the add entry', async () => {
    setUp()
    await expect.element(block()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(expiry()).not.toBeInTheDocument()
  })

  it('opens the contract section in the sign entry, its choices summed up above its fields', async () => {
    setUp({ entry: 'sign' })
    await expect.element(block()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(summary('Full-time · Owned · Not homegrown')).toBeVisible()
    await expect.element(expiry()).toHaveTextContent('Pick a date')
  })
})

describe('the sign entry', () => {
  const cell = (name: string) => named('gridcell', name)

  it('opens on a target’s name, position and role, landing on Age', async () => {
    setUp({
      entry: 'sign',
      prefill: { name: 'Marc Guéhi', positions: ['DC'], bestRole: 'Ball-Playing Centre-Back' },
    })
    await expect.element(age()).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
    await expect.element(cell('DC, Centre-Back')).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(named('button', 'Status & notes'))
    await expect
      .element(page.getByRole('textbox', { name: 'Best role' }))
      .toHaveValue('Ball-Playing Centre-Back')
  })

  it('opens a position-only target on Name', async () => {
    setUp({ entry: 'sign', prefill: { name: '', positions: ['ST'], bestRole: '' } })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('')
  })

  it('requires a position where the group left it open', async () => {
    const events = setUp({ entry: 'sign', prefill: { name: 'Ben White', positions: [] } })
    await userEvent.click(named('slider', 'Current ability'))
    await userEvent.keyboard('3')
    await userEvent.click(named('slider', 'Potential'))
    await userEvent.keyboard('4{Enter}')
    expect(events.saved).toHaveLength(0)
    await expect.element(page.getByText('A player needs at least one position')).toBeVisible()
  })

  it('has one save, since there is no blank form to add another to', async () => {
    setUp({ entry: 'sign' })
    await expect.element(save()).toBeVisible()
    await expect.element(named('button', 'Save and add another player')).not.toBeInTheDocument()
  })
})

describe('the sections', () => {
  it("never clip a select's list, which lies over the section below", async () => {
    setUp()
    await userEvent.click(named('combobox', 'Nationality'))
    const list = page.getByRole('listbox', { name: 'Nationality' }).element()
    await expect.poll(() => list.getBoundingClientRect().height).toBeGreaterThan(200)
    const { left, width, bottom } = list.getBoundingClientRect()
    const atFoot = document.elementFromPoint(left + width / 2, bottom - 4)
    expect(list.contains(atFoot)).toBe(true)
  })
})

describe('the Tab run', () => {
  it('is 12 stops from Age to Save, with the last two sections folded', async () => {
    setUp()
    await expect.element(age()).toHaveFocus()
    const stops = [focused()]
    while (document.activeElement !== save().element() && stops.length < 20) {
      await userEvent.tab()
      stops.push(focused())
    }
    expect(stops).toEqual([
      'Age',
      'Nationality',
      'Ratings',
      'Current ability',
      'Youth scale',
      'Potential',
      'Positions',
      'GK, Goalkeeper',
      'Best position',
      // Its text carries the summary, which is its description, not its name.
      expect.stringMatching(/^Contract & registration/),
      'Status & notes',
      'Save player',
    ])
  })

  it("takes the block's fields once Enter opens it", async () => {
    setUp()
    block().element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(block()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.tab()
    await expect.element(expiry()).toHaveFocus()
    for (const name of [
      'Wage',
      'Transfer value from',
      'Transfer value to',
      'Contract type',
      'Playing time',
      'Ownership',
    ]) {
      await userEvent.tab()
      expect(focused()).toBe(name)
    }
  })
})

describe('Enter', () => {
  it('saves from a text field, a slider, the Youth scale checkbox and the positions grid', async () => {
    const events = setUp()
    await fillRequired()
    // Focused, not clicked: a click on the stars sets the rating, and one on
    // the grid toggles a code.
    for (const control of [
      age(),
      named('slider', 'Potential'),
      page.getByRole('checkbox', { name: 'Youth scale' }),
      named('gridcell', 'DC, Centre-Back'),
    ]) {
      control.element().focus()
      await userEvent.keyboard('{Enter}')
    }
    expect(events.saved).toHaveLength(4)
  })

  it('saves from the contract expiry, where Space opens the calendar instead', async () => {
    const events = setUp({ entry: 'sign' })
    await fillRequired()
    expiry().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toHaveLength(1)
    // The calendar is a second grid beside the positions grid.
    const grids = () => page.getByRole('grid').elements().length
    expect(grids()).toBe(1)
    await userEvent.keyboard(' ')
    await expect.poll(grids).toBe(2)
    expect(events.saved).toHaveLength(1)
  })

  it('folds or unfolds a section from its header, without saving', async () => {
    const events = setUp()
    named('button', 'Ratings').element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(named('button', 'Ratings')).toHaveAttribute('aria-expanded', 'false')
    expect(events.saved).toEqual([])
  })

  it('does nothing on a closed select', async () => {
    const events = setUp()
    await fillRequired()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toEqual([])
  })

  it('picks in an open select, without saving', async () => {
    const events = setUp()
    await fillRequired()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('wales{Enter}')
    await expect.element(named('combobox', 'Nationality')).toHaveValue('Wales')
    expect(events.saved).toEqual([])
  })
})

describe('Esc', () => {
  it('goes back, and never past the form', async () => {
    const events = setUp()
    await userEvent.keyboard('2')
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
    expect(events.escapesPast).toBe(0)
    expect(draft().age).toBe(2)
  })

  it('first closes an open select', async () => {
    const events = setUp()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(0)
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
  })
})

describe('saving', () => {
  it('hands over the player and positions the package accepted', async () => {
    const events = setUp()
    await userEvent.keyboard('24')
    await fillRequired()
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toEqual([
      {
        player: expect.objectContaining({
          name: 'Marc Guéhi',
          age: 24,
          current_ability_stars: 3,
          potential_floor: 4,
          potential_ceiling: 4,
          best_position: null,
          club_id: '7f0c7c1e-4f0a-4c39-9c39-1d8c3c1e6a10',
        }),
        // The base grid: Shift+Space on DC takes only the group members it shows.
        positions: ['DC'],
        another: false,
      },
    ])
  })

  it("saves the block's choices, and its summary follows them", async () => {
    const events = setUp({ entry: 'sign' })
    await fillRequired()
    await userEvent.click(page.getByRole('checkbox', { name: 'Youth scale' }))
    for (const [label, typed] of [
      ['Contract type', 'youth'],
      ['Ownership', 'on loan'],
      ['Homegrown status', 'at club'],
      ['Counts as foreign', 'yes'],
    ] as const) {
      await userEvent.click(named('combobox', label))
      await userEvent.keyboard(`${typed}{Enter}`)
    }
    await expect.element(summary('Youth · On loan · Trained at club')).toBeVisible()
    await userEvent.click(expiry())
    await userEvent.click(page.getByRole('button', { name: /(^|\s)30 November 2026$/ }))
    await expect.element(expiry()).toHaveTextContent('30 Nov 2026')
    await userEvent.fill(wage(), '45000')
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player).toMatchObject({
      current_ability_scale: 'youth',
      contract_type: 'youth',
      ownership: 'on_loan',
      homegrown_status: 'trained_at_club',
      counts_as_foreign: true,
      contract_expiry: '2026-11-30',
      wage_amount: 45000,
    })
  })

  it('asks for another player only from Save and add another player', async () => {
    const events = setUp()
    await fillRequired()
    await userEvent.click(named('button', 'Save and add another player'))
    await userEvent.click(save())
    expect(events.saved.map((saved) => saved.another)).toEqual([true, false])
  })

  it('shows refusals under their fields and focuses the first', async () => {
    const events = setUp()
    await userEvent.keyboard('200{Enter}')
    expect(events.saved).toEqual([])
    await expect.element(age()).toHaveFocus()
    await expect.element(age()).toHaveAccessibleDescription('Too big: expected number to be <=50')
    await expect.element(age()).toHaveAttribute('aria-invalid', 'true')
    expect(page.getByText('Needs a star rating.').elements()).toHaveLength(2)
    const current = named('slider', 'Current ability')
    await expect.element(current).toHaveAttribute('aria-invalid', 'true')
    await expect.element(current).toHaveAccessibleDescription('Needs a star rating.')
    await expect
      .element(named('slider', 'Potential'))
      .toHaveAccessibleDescription('Needs a star rating.')
    await expect
      .element(page.getByRole('grid', { name: 'Positions' }))
      .toHaveAccessibleDescription(/A player needs at least one position$/)
    await expect
      .element(page.getByRole('grid', { name: 'Positions' }))
      .toHaveAttribute('data-invalid', 'true')
    await expect.element(page.getByText('A player needs at least one position')).toBeVisible()
  })

  it('refuses an empty position set, focusing the grid', async () => {
    setUp()
    await fillRequired()
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}{Enter}')
    await expect.element(page.getByText('A player needs at least one position')).toBeVisible()
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    await expect.element(named('gridcell', 'GK, Goalkeeper')).toHaveFocus()
  })

  it('opens the contract section before focusing a refused field inside it', async () => {
    setUp()
    await fillRequired()
    block().element().focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.fill(wage(), '-5')
    block().element().focus()
    await userEvent.keyboard('{Enter}')
    await expect.element(block()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    await expect.element(block()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(wage()).toHaveAccessibleDescription('Cannot be negative.')
    await expect.element(wage()).toHaveFocus()
  })

  it("shows the save's own refusal above Save, and focuses Save", async () => {
    const events = setUp()
    events.result = {
      ok: false,
      reason: 'invalid',
      rejections: [
        {
          entity: 'player',
          id: null,
          label: null,
          index: null,
          rule: 'duplicate',
          path: [],
          message: 'This player is already in the save.',
        },
      ],
    }
    await fillRequired()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByText('This player is already in the save.')).toBeVisible()
    await expect.element(save()).toHaveFocus()

    events.result = { ok: false, reason: 'reloading' }
    await userEvent.keyboard('{Enter}')
    await expect
      .element(page.getByText('The save is reloading. Save again in a moment.'))
      .toBeVisible()
  })

  it('shows a blank name and a negative wage under their fields', async () => {
    setUp({ entry: 'sign' })
    await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), ' ')
    await userEvent.fill(wage(), '-5')
    await userEvent.keyboard('{Enter}')
    const name = page.getByRole('textbox', { name: 'Name' })
    await expect.element(name).toHaveFocus()
    await expect.element(name).toHaveAccessibleDescription('Cannot be blank.')
    await expect.element(wage()).toHaveAccessibleDescription('Cannot be negative.')
  })
})

describe('errors the save returns', () => {
  it('are tied to the selects they belong to', async () => {
    const events = setUp()
    const refused = (path: string, message: string) => ({
      entity: 'player' as const,
      id: null,
      label: null,
      index: null,
      rule: 'shape' as const,
      path: [path],
      message,
    })
    events.result = {
      ok: false,
      reason: 'invalid',
      rejections: [
        refused('contract_expiry', 'Not a real date.'),
        refused('contract_type', 'Not a contract type.'),
        refused('playing_time', 'Not a playing time.'),
        refused('ownership', 'Not an ownership.'),
        refused('homegrown_status', 'Not a homegrown status.'),
        refused('counts_as_foreign', 'Not a choice.'),
        refused('nationality', 'Not a nation the game defines.'),
      ],
    }
    await fillRequired()
    await userEvent.keyboard('{Enter}')
    const nation = named('combobox', 'Nationality')
    await expect.element(nation).toHaveFocus()
    await expect.element(nation).toHaveAttribute('aria-invalid', 'true')
    await expect.element(nation).toHaveAccessibleDescription('Not a nation the game defines.')
    // The first error is outside the block, so the block stays folded.
    await expect.element(block()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(block())
    await expect
      .element(named('combobox', 'Counts as foreign'))
      .toHaveAccessibleDescription('Not a choice.')
    await expect.element(expiry()).toHaveAttribute('aria-invalid', 'true')
    await expect.element(expiry()).toHaveAccessibleDescription(/Not a real date\.$/)
    for (const [label, message] of [
      ['Contract type', 'Not a contract type.'],
      ['Playing time', 'Not a playing time.'],
      ['Ownership', 'Not an ownership.'],
      ['Homegrown status', 'Not a homegrown status.'],
    ]) {
      await expect.element(named('combobox', label!)).toHaveAccessibleDescription(message!)
    }
  })
})

describe('playing time', () => {
  it('offers the outfield list, and saves the pick', async () => {
    const events = setUp({ entry: 'sign' })
    await userEvent.click(named('combobox', 'Playing time'))
    await expect
      .element(page.getByRole('option', { name: 'Cup Goalkeeper' }))
      .not.toBeInTheDocument()
    await userEvent.keyboard('impact{Enter}')
    await expect.element(named('combobox', 'Playing time')).toHaveValue('Impact Sub')
    await userEvent.click(named('button', 'Clear Playing time'))
    await expect.element(named('combobox', 'Playing time')).toHaveValue('')
    await userEvent.click(named('combobox', 'Playing time'))
    await userEvent.keyboard('impact{Enter}')
    await fillRequired()
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.playing_time).toBe('impact_sub')
  })
})

describe('best position', () => {
  const best = () => named('combobox', 'Best position')
  const options = () =>
    page
      .getByRole('option')
      .elements()
      .map((option) => option.textContent?.trim())

  it('offers the base positions the grid covers, and is cleared when it stops covering one', async () => {
    const events = setUp()
    await fillRequired()
    named('gridcell', 'DM, Defensive Midfield').element().focus()
    await userEvent.keyboard(' ')
    await userEvent.click(best())
    expect(options()).toEqual(['DC', 'DM'])
    await userEvent.keyboard('dm{Enter}')
    await expect.element(best()).toHaveValue('DM')

    named('gridcell', 'DM, Defensive Midfield').element().focus()
    await userEvent.keyboard(' ')
    await expect.element(best()).toHaveValue('')
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.best_position).toBeNull()
  })

  it('is saved as the player’s best position', async () => {
    const events = setUp()
    await fillRequired()
    await userEvent.click(best())
    await userEvent.keyboard('dc{Enter}')
    age().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.best_position).toBe('DC')
  })
})

describe('current ability above potential', () => {
  it('is refused under Current ability, which takes focus', async () => {
    const events = setUp()
    await fillRequired()
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('{End}')
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toEqual([])
    const current = named('slider', 'Current ability')
    await expect.element(current).toHaveFocus()
    await expect
      .element(current)
      .toHaveAccessibleDescription(
        "Current ability can't be higher than potential — 5★ against 4★.",
      )
  })

  it('is allowed on the youth scale', async () => {
    const events = setUp()
    await fillRequired()
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('{End}')
    await userEvent.click(page.getByRole('checkbox', { name: 'Youth scale' }))
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player).toMatchObject({
      current_ability_stars: 5,
      current_ability_scale: 'youth',
    })
  })
})

describe('the edit entry', () => {
  const stored = ENTITY_SCHEMAS.player.parse({
    id: '3d0f4f8e-8a0e-4d8e-9a43-2b8f6f1d9a01',
    club_id: '7f0c7c1e-4f0a-4c39-9c39-1d8c3c1e6a10',
    name: 'Jordan Pickford',
    age: 32,
    best_position: 'GK',
    best_role: 'SK',
    current_ability_stars: 4,
    current_ability_scale: 'first_team',
    potential_floor: 4,
    potential_ceiling: 4.5,
    availability: 'injured',
    availability_note: 'Back in two weeks',
    transfer_value_low: 20000000,
    transfer_value_high: 30000000,
    hierarchy: 'team_leader',
    notes: 'Penalty saver',
    created_at: '2026-11-14T12:00:00.000Z',
  })
  const editing = () => setUp({ entry: 'edit', player: { player: stored, positions: ['GK'] } })
  const name = () => page.getByRole('textbox', { name: 'Name' })

  it('opens on Name with every field the player has, every section open', async () => {
    editing()
    await expect.element(name()).toHaveFocus()
    await expect.element(name()).toHaveValue('Jordan Pickford')
    await expect.element(age()).toHaveValue(32)
    await expect
      .element(named('slider', 'Current ability'))
      .toHaveAttribute('aria-valuetext', '4 FT')
    await expect
      .element(named('gridcell', 'GK, Goalkeeper'))
      .toHaveAttribute('aria-selected', 'true')
    await expect.element(named('combobox', 'Best position')).toHaveValue('GK')
    for (const section of ['Details', 'Ratings', 'Positions', 'Status & notes']) {
      await expect.element(named('button', section)).toHaveAttribute('aria-expanded', 'true')
    }
    await expect.element(block()).toHaveAttribute('aria-expanded', 'true')
    await expect
      .element(page.getByRole('spinbutton', { name: 'Transfer value from' }))
      .toHaveValue(20000000)
    await expect
      .element(page.getByRole('spinbutton', { name: 'Transfer value to' }))
      .toHaveValue(30000000)
    await expect.element(page.getByRole('textbox', { name: 'Best role' })).toHaveValue('SK')
    await expect.element(named('combobox', 'Hierarchy')).toHaveValue('Team leader')
    await expect.element(named('combobox', 'Availability')).toHaveValue('Injured')
    await expect
      .element(page.getByRole('textbox', { name: 'Availability note' }))
      .toHaveValue('Back in two weeks')
    await expect.element(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Penalty saver')
  })

  it('saves under the same id with one Save, and no add-another', async () => {
    const events = editing()
    expect(named('button', 'Save and add another player').query()).toBeNull()
    await userEvent.click(named('combobox', 'Availability'))
    await userEvent.keyboard('available{Enter}')
    await userEvent.click(named('combobox', 'Hierarchy'))
    await userEvent.keyboard('highly{Enter}')
    await userEvent.click(named('button', 'Save changes'))
    expect(events.saved).toEqual([
      {
        player: expect.objectContaining({
          id: stored.id,
          club_id: stored.club_id,
          created_at: stored.created_at,
          availability: 'available',
          hierarchy: 'highly_influential',
          best_position: 'GK',
          notes: 'Penalty saver',
        }),
        positions: ['GK'],
        another: false,
      },
    ])
  })

  it('saves the typed transfer value, best role and availability note', async () => {
    const events = editing()
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Transfer value from' }), '15000000')
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Transfer value to' }), '25000000')
    await userEvent.fill(page.getByRole('textbox', { name: 'Best role' }), 'GK')
    await userEvent.fill(page.getByRole('textbox', { name: 'Availability note' }), 'Fit again')
    await userEvent.click(named('button', 'Save changes'))
    expect(events.saved[0]?.player).toMatchObject({
      transfer_value_low: 15000000,
      transfer_value_high: 25000000,
      best_role: 'GK',
      availability_note: 'Fit again',
    })
  })

  it('takes a new line in the notes, never a save', async () => {
    const events = editing()
    await userEvent.click(page.getByRole('textbox', { name: 'Notes' }))
    await userEvent.keyboard('{End}{Enter}Sell in January')
    expect(events.saved).toEqual([])
    await expect
      .element(page.getByRole('textbox', { name: 'Notes' }))
      .toHaveValue('Penalty saver\nSell in January')
  })

  it('shows stored side slots on their base, and saves the bases', async () => {
    const events = setUp({
      entry: 'edit',
      player: {
        player: { ...stored, best_position: 'DC', playing_time: null },
        positions: ['DCR', 'DCL'],
      },
    })
    const dc = named('gridcell', 'DC, Centre-Back')
    await expect.element(dc).toHaveAttribute('aria-selected', 'true')
    // Removable like any other code: off, then back on.
    dc.element().focus()
    await userEvent.keyboard(' ')
    await expect.element(dc).toHaveAttribute('aria-selected', 'false')
    await userEvent.keyboard(' {Enter}')
    expect(events.saved[0]?.positions).toEqual(['DC'])
  })

  it('goes back on Esc', async () => {
    const events = editing()
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
  })
})
