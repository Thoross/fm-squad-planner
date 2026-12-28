// The one create form (ADR 0006) in real Chromium: the two columns and the
// summary strip, the Tab run, Enter, Esc and Cancel, and refused saves.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { newDraft } from '#lib/players/draft.ts'
import Harness, { type FormEvents } from './testing/FormHarness.svelte'
import { named } from './testing/named.ts'
import { expectEmptyNameFocused, fillRatings, formColumns } from './testing/player-form.ts'
import { player } from '#specs/fixtures/utils.ts'
import { expectListUnclipped } from '#specs/utils/combobox.ts'
import { addonsOf as addons } from '#specs/utils/input-group.ts'

const ok = { ok: true } as const

async function setUp(props: Partial<Omit<Parameters<typeof render>[1], 'events'>> = {}) {
  const events: FormEvents = { saved: [], backs: 0, escapesPast: 0, result: ok }
  await render(Harness, { props: { events, ...props } })
  return events
}

const age = () => page.getByRole('spinbutton', { name: 'Age' })
const save = () => named('button', 'Save player')
const expiry = () => named('button', 'Contract expiry')
const wage = () => page.getByRole('spinbutton', { name: 'Wage (p/w)' })
const youth = () => page.getByRole('switch', { name: 'Youth scale' })
const strip = () => page.getByTestId('player-summary')
const toFix = () => page.getByTestId('to-fix')
/** The summary strip's words, spaces collapsed. */
const stripText = () => strip().element().textContent!.replace(/\s+/g, ' ').trim()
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
  await fillRatings()
  named('gridcell', 'DC, Centre-Back').element().focus()
  await userEvent.keyboard('{Shift>} {/Shift}')
}

describe('entry', () => {
  it('lands on Age with the name prefilled behind Shift+Tab', async () => {
    await setUp()
    await expect.element(age()).toHaveFocus()
    await userEvent.tab({ shift: true })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
  })

  it('lands on Name when nothing was typed before Create', async () => {
    await setUp({ name: '' })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
  })

  it('reopens a kept draft with the newly typed name', async () => {
    await setUp({ kept: { ...newDraft({ name: 'Marc' }), age: 24 }, name: 'Marc Guéhi' })
    await expect.element(age()).toHaveValue(24)
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
  })

  it('keeps a kept draft’s name when reopened with none typed', async () => {
    await setUp({ kept: { ...newDraft({ name: 'Marc' }), age: 24 }, name: '' })
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc')
    await expect.element(age()).toHaveValue(24)
  })

  it('shows every group at once, registration and contract in the right panel', async () => {
    await setUp()
    for (const heading of [
      'Player',
      'Ratings',
      'Positions',
      'Status & notes',
      'Registration',
      'Contract',
    ]) {
      await expect.element(page.getByRole('heading', { name: heading })).toBeVisible()
    }
    await expect.element(expiry()).toHaveTextContent('Pick a date')
    await expect
      .element(page.getByText('One figure is fine: FM often shows a single value.'))
      .toBeVisible()
  })

  it('sums the player up above the form, as typed', async () => {
    await setUp({ name: '' })
    await expect
      .poll(stripText)
      .toBe('In the squad Unnamed player Age ? · No positions yet CA ? PA ?')
    await userEvent.keyboard('Marc')
    await userEvent.tab()
    await userEvent.keyboard('24')
    await fillRequired()
    await expect.poll(stripText).toBe('In the squad Marc Age 24 · D (C) CA 3 FT PA 4')
  })
})

// On a 1280px page, so the split is seen to follow the form's host, not the
// viewport (issue FE16).
describe('the two columns', () => {
  let was: [number, number]
  beforeEach(() => {
    was = [window.innerWidth, window.innerHeight]
    return page.viewport(1280, 900)
  })
  afterEach(() => page.viewport(...was))

  it('sets the panel beside the player column in a 5xl dialog’s 960px', async () => {
    await setUp({ entry: 'sign', width: 960 })
    await expect.element(page.getByTestId('registration-panel')).toBeVisible()
    expect(formColumns()).toBe('side by side')
  })

  it('stacks the panel under the player column in a host too narrow for both', async () => {
    await setUp({ entry: 'sign', width: 608 })
    await expect.element(page.getByTestId('registration-panel')).toBeVisible()
    expect(formColumns()).toBe('stacked')
  })
})

describe('the best role', () => {
  const role = () => named('combobox', 'Best role')

  it('is disabled with a hint until positions are picked', async () => {
    await setUp()
    await expect.element(role()).toBeDisabled()
    await expect.element(role()).toHaveAttribute('placeholder', 'Pick positions first')
    await fillRequired()
    await expect.element(role()).toBeEnabled()
  })

  it('offers the in-possession roles of the positions’ groups, keyed by group', async () => {
    await setUp()
    await fillRequired()
    await userEvent.click(role())
    await expect
      .poll(() =>
        page
          .getByRole('option')
          .elements()
          .map((o) => o.textContent!.trim()),
      )
      .toEqual([
        'Advanced Centre-Back Centre-Back',
        'Ball-Playing Centre-Back Centre-Back',
        'Centre-Back Centre-Back',
        'No-Nonsense Centre-Back Centre-Back',
        'Overlapping Centre-Back Centre-Back',
        'Wide Centre-Back Centre-Back',
      ])
    await userEvent.click(named('option', 'Wide Centre-Back Centre-Back'))
    await expect.element(role()).toHaveValue('Wide Centre-Back')
    expect(draft().bestRole).toBe('Centre-Back::Wide Centre-Back')
  })
})

describe('the sign entry', () => {
  const cell = (name: string) => named('gridcell', name)

  it('opens on a target’s name, position and role, landing on Age', async () => {
    await setUp({
      entry: 'sign',
      prefill: { name: 'Marc Guéhi', positions: ['DC'], bestRole: 'Ball-Playing Centre-Back' },
    })
    await expect.element(age()).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
    await expect.element(cell('DC, Centre-Back')).toHaveAttribute('aria-selected', 'true')
    await expect.element(named('combobox', 'Best role')).toHaveValue('Ball-Playing Centre-Back')
  })

  it('opens a position-only target on Name', async () => {
    await setUp({ entry: 'sign', prefill: { name: '', positions: ['ST'], bestRole: '' } })
    await expectEmptyNameFocused()
  })

  it('requires a position where the group left it open', async () => {
    const events = await setUp({ entry: 'sign', prefill: { name: 'Ben White', positions: [] } })
    await fillRatings()
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toHaveLength(0)
    await expect.element(toFix()).toMatchTextContent('A player needs at least one position')
  })

  it('has one save, since there is no blank form to add another to', async () => {
    await setUp({ entry: 'sign' })
    await expect.element(save()).toBeVisible()
    await expect.element(named('button', 'Save and add another')).not.toBeInTheDocument()
  })
})

describe('a name already in the squad', () => {
  const name = () => named('textbox', 'Name')
  const squad = [
    {
      player: { ...player(crypto.randomUUID(), 'José Gómez'), age: 24 },
      positions: ['DC'] as const,
    },
  ]
  const WARNING =
    'José Gómez (24, D (C)) is already in the squad. You can still add another player with this name.'

  it('warns under Name as it is typed, and clears once it differs', async () => {
    await setUp({ name: '', squad })
    await userEvent.fill(name(), 'jose  gome')
    await expect.element(name()).toHaveAccessibleDescription('')
    await userEvent.keyboard('z')
    await expect.element(page.getByText(WARNING)).toBeVisible()
    await expect.element(name()).toHaveAccessibleDescription(WARNING)
    await userEvent.keyboard('a')
    await expect.element(page.getByText(WARNING)).not.toBeInTheDocument()
    await expect.element(name()).toHaveAccessibleDescription('')
  })

  it('warns on opening with a matching name, announced as a change', async () => {
    // A live region is only announced for text that changes once the browser
    // has shown it, so what counts is its text at each frame.
    const said: string[] = []
    const watch = () => {
      const text = document.querySelector('form [aria-live="polite"]')?.textContent
      if (text !== undefined && text !== said.at(-1)) {
        said.push(text)
      }
      frame = requestAnimationFrame(watch)
    }
    let frame = requestAnimationFrame(watch)
    await setUp({ entry: 'sign', name: 'JOSE GOMEZ', squad })
    await expect.element(age()).toHaveFocus()
    await expect.poll(() => said.at(-1)).toBe(WARNING)
    cancelAnimationFrame(frame)
    expect(said).toEqual(['', WARNING])
  })

  it('is no error: the field stays valid and the save goes through', async () => {
    const events = await setUp({ name: 'José Gómez', squad })
    await expect.element(page.getByText(WARNING)).toBeVisible()
    await userEvent.keyboard('{Enter}')
    // Refused for what is missing, never for the name.
    expect(events.saved).toEqual([])
    await expect.element(name()).not.toHaveAttribute('aria-invalid')
    await expect.element(toFix()).toBeVisible()
    await expect.element(toFix()).not.toMatchTextContent(/already in the squad/)
    await expect.element(named('slider', 'Current ability')).toHaveFocus()

    await fillRequired()
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toHaveLength(1)
  })

  it('keeps a refused name’s error as its description', async () => {
    await setUp({ name: '', squad })
    await userEvent.keyboard('{Enter}')
    await expect.element(name()).toHaveAttribute('aria-invalid', 'true')
    await expect.element(name()).toHaveAccessibleDescription(/\S/)
  })
})

describe('the selects', () => {
  it("never clip a select's list, which lies over the section below", async () => {
    await setUp()
    await expectListUnclipped('Nationality', 200)
  })
})

describe('the Tab run', () => {
  it('runs down the left column, then the right panel, then the footer', async () => {
    await setUp()
    await expect.element(age()).toHaveFocus()
    const stops = [focused()]
    while (document.activeElement !== save().element() && stops.length < 30) {
      await userEvent.tab()
      stops.push(focused())
    }
    expect(stops).toEqual([
      'Age',
      'Nationality',
      'Current ability',
      'Youth scale',
      'Potential',
      'GK, Goalkeeper',
      // Best role is disabled until positions are picked.
      'Playing time',
      'Hierarchy',
      'Availability',
      'Availability note',
      'Notes',
      'Counts as foreign',
      'Homegrown status',
      'Contract type',
      'Ownership',
      'Contract expiry',
      'Wage (p/w)',
      'Transfer value from',
      'Transfer value to',
      'Cancel',
      'Save and add another',
      'Save player',
    ])
  })
})

describe('Enter', () => {
  it('saves from a text field, a slider, the Youth scale switch and the positions grid', async () => {
    const events = await setUp()
    await fillRequired()
    // Focused, not clicked: a click on the stars sets the rating, and one on
    // the grid toggles a code.
    for (const control of [
      age(),
      named('slider', 'Potential'),
      youth(),
      named('gridcell', 'DC, Centre-Back'),
    ]) {
      control.element().focus()
      await userEvent.keyboard('{Enter}')
    }
    expect(events.saved).toHaveLength(4)
    await expect.element(youth()).not.toBeChecked()
  })

  it('saves from the contract expiry, where Space opens the calendar instead', async () => {
    const events = await setUp({ entry: 'sign' })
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

  it('does nothing on a closed select', async () => {
    const events = await setUp()
    await fillRequired()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('{Escape}')
    await userEvent.keyboard('{Enter}')
    expect(events.saved).toEqual([])
  })

  it('picks in an open select, without saving', async () => {
    const events = await setUp()
    await fillRequired()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('wales{Enter}')
    await expect.element(named('combobox', 'Nationality')).toHaveValue('Wales')
    expect(events.saved).toEqual([])
  })
})

describe('Esc', () => {
  it('goes back, and never past the form', async () => {
    const events = await setUp()
    await userEvent.keyboard('2')
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
    expect(events.escapesPast).toBe(0)
    expect(draft().age).toBe(2)
  })

  it('is what Cancel does too, without saving', async () => {
    const events = await setUp()
    await fillRequired()
    await userEvent.click(named('button', 'Cancel'))
    expect(events.backs).toBe(1)
    expect(events.saved).toEqual([])
  })

  it('first closes an open select', async () => {
    const events = await setUp()
    await userEvent.click(named('combobox', 'Nationality'))
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(0)
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
  })
})

describe('saving', () => {
  it('hands over the player and positions the package accepted', async () => {
    const events = await setUp()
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
          best_position: 'DC',
          club_id: '7f0c7c1e-4f0a-4c39-9c39-1d8c3c1e6a10',
        }),
        // The base grid: Shift+Space on DC takes only the group members it shows.
        positions: ['DC'],
        another: false,
      },
    ])
  })

  it('saves the registration and contract choices', async () => {
    const events = await setUp({ entry: 'sign' })
    await fillRequired()
    await userEvent.click(youth())
    for (const [label, typed] of [
      ['Contract type', 'youth'],
      ['Ownership', 'on loan'],
      ['Homegrown status', 'at club'],
      ['Counts as foreign', 'yes'],
    ] as const) {
      await userEvent.click(named('combobox', label))
      await userEvent.keyboard(`${typed}{Enter}`)
    }
    await userEvent.click(expiry())
    await userEvent.click(page.getByRole('button', { name: /(^|\s)30 November 2026$/ }))
    await expect.element(expiry()).toHaveTextContent('30/11/2026')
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

  it('asks for another player only from Save and add another', async () => {
    const events = await setUp()
    await fillRequired()
    await userEvent.click(named('button', 'Save and add another'))
    await userEvent.click(save())
    age().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(events.saved.map((saved) => saved.another)).toEqual([true, false, false])
  })

  it('lists the refusals at the top, shows each under its field, and focuses the first', async () => {
    const events = await setUp()
    await userEvent.keyboard('200{Enter}')
    expect(events.saved).toEqual([])
    await expect.element(toFix()).toMatchTextContent(/^4 things to fix before saving/)
    expect(
      toFix()
        .getByRole('button')
        .elements()
        .map((button) => button.textContent!.trim()),
    ).toEqual([
      'Age must be a whole number between 14 and 50.',
      'Needs a star rating.',
      'Needs a star rating.',
      'A player needs at least one position',
    ])
    await expect.element(age()).toHaveFocus()
    await expect
      .element(age())
      .toHaveAccessibleDescription('Age must be a whole number between 14 and 50.')
    await expect.element(age()).toHaveAttribute('aria-invalid', 'true')
    expect(page.getByText('Needs a star rating.').elements()).toHaveLength(4)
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
  })

  it('focuses a field from its line in the list', async () => {
    await setUp()
    await userEvent.keyboard('200{Enter}')
    await userEvent.click(
      toFix().getByRole('button', { name: 'A player needs at least one position' }),
    )
    await expect.element(named('gridcell', 'GK, Goalkeeper')).toHaveFocus()
  })

  it('refuses an empty position set, focusing the grid', async () => {
    await setUp()
    await fillRequired()
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}{Enter}')
    await expect.element(toFix()).toMatchTextContent(/^1 thing to fix before saving/)
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    await expect.element(named('gridcell', 'GK, Goalkeeper')).toHaveFocus()
  })

  it('focuses a refused field in the right panel', async () => {
    await setUp()
    await fillRequired()
    await userEvent.fill(wage(), '-5')
    await userEvent.click(age())
    await userEvent.keyboard('{Enter}')
    await expect.element(wage()).toHaveAccessibleDescription('Cannot be negative.')
    await expect.element(wage()).toHaveFocus()
  })

  it("shows the save's own refusal above Save, and focuses Save", async () => {
    const events = await setUp()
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
    // It belongs to no field, so it shows by Save alone.
    await expect.element(toFix()).not.toBeInTheDocument()

    events.result = { ok: false, reason: 'reloading' }
    await userEvent.keyboard('{Enter}')
    await expect
      .element(page.getByText('The save is reloading. Save again in a moment.'))
      .toBeVisible()
  })

  it('shows a blank name and a negative wage under their fields', async () => {
    await setUp({ entry: 'sign' })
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
    const events = await setUp()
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
    const events = await setUp({ entry: 'sign' })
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

  /** Toggle a base position's cell in the grid. */
  async function toggle(cell: string) {
    named('gridcell', cell).element().focus()
    await userEvent.keyboard(' ')
  }

  it('is hidden and takes the base when the grid covers only one', async () => {
    const events = await setUp()
    await fillRequired()
    await expect.element(best()).not.toBeInTheDocument()
    age().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.best_position).toBe('DC')
  })

  it('offers the base positions the grid covers, and is cleared when it stops covering one', async () => {
    const events = await setUp()
    await fillRequired()
    await toggle('DM, Defensive Midfield')
    await toggle('ST, Striker')
    await userEvent.click(best())
    expect(options()).toEqual(['DC', 'DM', 'ST'])
    await userEvent.keyboard('dm{Enter}')
    await expect.element(best()).toHaveValue('DM')

    await toggle('DM, Defensive Midfield')
    await expect.element(best()).toHaveValue('')
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.best_position).toBeNull()
  })

  it('is saved as the player’s best position', async () => {
    const events = await setUp()
    await fillRequired()
    await toggle('DM, Defensive Midfield')
    await userEvent.click(best())
    await userEvent.keyboard('dm{Enter}')
    age().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player.best_position).toBe('DM')
  })

  it('gives a goalkeeper the goalkeeper playing times once GK is picked', async () => {
    await setUp()
    await toggle('GK, Goalkeeper')
    await userEvent.click(named('combobox', 'Playing time'))
    await expect.element(page.getByRole('option', { name: 'Cup Goalkeeper' })).toBeInTheDocument()
  })
})

describe('current ability above potential', () => {
  it('is refused under Current ability, which takes focus', async () => {
    const events = await setUp()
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
    const events = await setUp()
    await fillRequired()
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('{End}')
    await userEvent.click(youth())
    await userEvent.keyboard('{Enter}')
    expect(events.saved[0]?.player).toMatchObject({
      current_ability_stars: 5,
      current_ability_scale: 'youth',
    })
  })
})

describe('the money fields', () => {
  const addonsOf = (name: string) => addons(page.getByRole('spinbutton', { name }))

  it('show the save’s currency in the box, and the wage its period', async () => {
    await setUp()
    expect(addonsOf('Wage (p/w)')).toEqual(['£', 'p/w'])
    expect(addonsOf('Transfer value from')).toEqual(['£'])
    expect(addonsOf('Transfer value to')).toEqual(['£'])
    await expect
      .element(
        page.getByText(
          'In British pounds per week. Change the currency and wage period in Settings.',
          { exact: true },
        ),
      )
      .toBeVisible()
  })

  it('put a new player’s wage in the period it is opened with, the season’s', async () => {
    const events = await setUp({ prefill: { name: 'Marc Guéhi', wagePeriod: 'per_annum' } })
    expect(addonsOf('Wage (p/a)')).toEqual(['£', 'p/a'])
    await expect
      .element(page.getByText('In British pounds per annum.', { exact: false }))
      .toBeVisible()
    await fillRequired()
    await page.getByRole('spinbutton', { name: 'Wage (p/a)' }).fill('52000')
    await userEvent.click(save())
    expect(events.saved[0]?.player).toMatchObject({ wage_amount: 52000, wage_period: 'per_annum' })
  })

  it('follow another currency and a stored player’s period', async () => {
    const player = ENTITY_SCHEMAS.player.parse({
      id: crypto.randomUUID(),
      club_id: '7f0c7c1e-4f0a-4c39-9c39-1d8c3c1e6a10',
      name: 'Bob Baker',
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
      created_at: '2026-11-14T12:00:00.000Z',
      wage_amount: 52000,
      wage_period: 'per_annum',
    })
    await setUp({ entry: 'edit', player: { player, positions: ['DC'] }, currency: 'EUR' })
    expect(addonsOf('Wage (p/a)')).toEqual(['€', 'p/a'])
    await expect.element(page.getByText('In euros per annum.', { exact: false })).toBeVisible()
    expect(addonsOf('Transfer value from')).toEqual(['€'])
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

  it('opens on Name with every field the player has', async () => {
    await editing()
    await expect.element(name()).toHaveFocus()
    await expect.element(name()).toHaveValue('Jordan Pickford')
    await expect.element(age()).toHaveValue(32)
    await expect
      .element(named('slider', 'Current ability'))
      .toHaveAttribute('aria-valuetext', '4 FT')
    await expect
      .element(named('gridcell', 'GK, Goalkeeper'))
      .toHaveAttribute('aria-selected', 'true')
    await expect.element(named('combobox', 'Best position')).not.toBeInTheDocument()
    await expect.poll(stripText).toBe('In the squad Jordan Pickford Age 32 · GK CA 4 FT PA 4–4.5')
    await expect
      .element(page.getByRole('spinbutton', { name: 'Transfer value from' }))
      .toHaveValue(20000000)
    await expect
      .element(page.getByRole('spinbutton', { name: 'Transfer value to' }))
      .toHaveValue(30000000)
    // FM's abbreviation, as an import stores it: kept, though no option matches.
    await expect.element(named('combobox', 'Best role')).toHaveValue('SK')
    expect(draft().bestRole).toBe('SK')
    await expect.element(named('combobox', 'Hierarchy')).toHaveValue('Team leader')
    await expect.element(named('combobox', 'Availability')).toHaveValue('Injured')
    await expect
      .element(page.getByRole('textbox', { name: 'Availability note' }))
      .toHaveValue('Back in two weeks')
    await expect.element(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Penalty saver')
  })

  it('sums up a fixed potential and a nation in the strip', async () => {
    await setUp({
      entry: 'edit',
      player: {
        player: { ...stored, nationality: 'GB-ENG', potential_floor: 4, potential_ceiling: 4 },
        positions: ['GK'],
      },
    })
    await expect.poll(stripText).toBe('In the squad Jordan Pickford Age 32 · GK CA 4 FT PA 4')
    await expect.element(strip().getByRole('img', { name: 'England' })).toBeVisible()
  })

  it('saves under the same id with one Save, and no add-another', async () => {
    const events = await editing()
    expect(named('button', 'Save and add another').query()).toBeNull()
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
    const events = await editing()
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Transfer value from' }), '15000000')
    await userEvent.fill(page.getByRole('spinbutton', { name: 'Transfer value to' }), '25000000')
    await userEvent.click(named('combobox', 'Best role'))
    await userEvent.click(named('option', 'Ball-Playing Goalkeeper Goalkeeper'))
    await userEvent.fill(page.getByRole('textbox', { name: 'Availability note' }), 'Fit again')
    await userEvent.click(named('button', 'Save changes'))
    expect(events.saved[0]?.player).toMatchObject({
      transfer_value_low: 15000000,
      transfer_value_high: 25000000,
      best_role: 'Goalkeeper::Ball-Playing Goalkeeper',
      availability_note: 'Fit again',
    })
  })

  it('takes a new line in the notes, never a save', async () => {
    const events = await editing()
    await userEvent.click(page.getByRole('textbox', { name: 'Notes' }))
    await userEvent.keyboard('{End}{Enter}Sell in January')
    expect(events.saved).toEqual([])
    await expect
      .element(page.getByRole('textbox', { name: 'Notes' }))
      .toHaveValue('Penalty saver\nSell in January')
  })

  it('shows stored side slots on their base, and saves the bases', async () => {
    const events = await setUp({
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
    const events = await editing()
    await userEvent.keyboard('{Escape}')
    expect(events.backs).toBe(1)
  })
})

describe('age', () => {
  it('is bounded to 14–50, the range shared accepts', async () => {
    await setUp()
    await expect.element(age()).toHaveAttribute('min', '14')
    await expect.element(age()).toHaveAttribute('max', '50')
  })

  it.each(['13', '51', '19.5'])('refuses %s with a message that names the range', async (typed) => {
    const events = await setUp()
    await fillRequired()
    await age().fill(typed)
    await userEvent.click(save())
    expect(events.saved).toEqual([])
    await expect
      .element(toFix())
      .toMatchTextContent('Age must be a whole number between 14 and 50.')
  })
})
