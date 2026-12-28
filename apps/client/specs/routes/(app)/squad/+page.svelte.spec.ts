import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { showNoticeOnArrival } from '#lib/shell/arrival.ts'
import Page from '../../../../src/routes/(app)/squad/+page.svelte'
import { loadFixture, settleWrites, shared } from '#specs/utils/mocks.ts'
import type { Player, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { fullSave } from '../../../lib/storage/testing/fixtures'
import { expectMenuFitsPhone } from '#specs/utils/menu.ts'
import {
  expectEmptyNameFocused,
  fillRatings,
  formColumns,
} from '#specs/lib/players/testing/player-form.ts'
import { named } from '../../../lib/players/testing/named.ts'
import { submitWithRatings } from '#specs/lib/transfers/testing/sign-form.ts'
import { player } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

// The one active save, over a scripted store that loads a fixture save of two
// players, so adding one goes through the real queue.
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('#specs/utils/mocks.ts')).mockActiveSave(importOriginal),
)

const { store } = shared

// The table and its side panel; the phone layout has its own describe.
beforeEach(async () => {
  await page.viewport(1280, 900)
  await activeSave.boot()
})
afterEach(() => settleWrites(activeSave, store))

const dialog = () => page.getByRole('dialog', { name: 'Add player' })
const age = () => page.getByRole('spinbutton', { name: 'Age' })
const status = () => dialog().getByRole('status')
const rowNames = () =>
  page
    .getByRole('rowheader')
    .elements()
    // Each band's heading is a rowheader too.
    .filter((th) => th.getAttribute('scope') === 'row')
    // The name's button: the cell also holds the player's registration tags.
    .map((th) => th.querySelector('button')!.textContent.trim())
const panel = () => page.getByRole('complementary', { name: 'Selected player' })

/** Pick `name` in the table, then open the editor from their panel. */
async function openEditor(name: string) {
  await userEvent.click(named('button', name))
  await userEvent.click(panel().getByRole('button', { name: 'Edit player…' }))
}

/** Open the dialog and type `name`. */
const startAdding = async (name: string) => {
  await userEvent.click(named('button', 'Add a player…'))
  await expectEmptyNameFocused()
  await userEvent.keyboard(name)
}

describe('the squad list', () => {
  it("lists the active club's players", async () => {
    const players = activeSave.current!.document.players
    const elsewhere = player(crypto.randomUUID(), 'At Another Club')
    activeSave.current!.document.players = [...players, elsewhere]
    await render(Page)

    await expect.element(page.getByRole('table')).toBeVisible()
    expect(rowNames()).toEqual(['Alan Able', 'Bob Baker'])
    // A club the save doesn't have would make every later edit invalid.
    activeSave.current!.document.players = players
  })

  it('offers import when the squad is empty', async () => {
    const players = activeSave.current!.document.players
    activeSave.current!.document.players = []
    await render(Page)

    await expect.element(page.getByText('No players yet', { exact: true })).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Import a squad from FM…' }))
      .toHaveAttribute('href', '/import')
    activeSave.current!.document.players = players
  })

  it('shows an empty squad, and no Add player, before a save is loaded', async () => {
    const loaded = activeSave.current
    activeSave.current = null
    await render(Page)

    await expect.element(page.getByText('No players yet', { exact: true })).toBeVisible()
    expect(named('button', 'Add a player…').query()).toBeNull()
    activeSave.current = loaded
  })
})

describe('adding a player', () => {
  it('adds a player by keyboard, and lists them', async () => {
    await render(Page)
    await startAdding('Marc Guéhi')
    await userEvent.tab()
    await userEvent.keyboard('24')
    await userEvent.tab()
    await userEvent.keyboard('england{Enter}')
    // A picked nation adds its × to the run, then comes Current ability.
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.keyboard('3')
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.keyboard('4')
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}{Enter}')

    // Enter is Save player, which closes the dialog.
    await expect.element(dialog()).not.toBeInTheDocument()

    const row = page.getByRole('row').filter({ hasText: 'Marc Guéhi' })
    await expect.element(row.getByRole('cell').nth(0)).toHaveTextContent('24')
    await expect.element(row.getByRole('img', { name: 'England' })).toBeVisible()
    await expect.element(row.getByRole('cell').nth(1)).toHaveTextContent('D (C)')
    await expect.element(row.getByRole('img', { name: '3 FT' })).toBeVisible()
    await expect.element(row.getByRole('img', { name: '4' })).toBeVisible()
    expect(store.sent.at(-1)?.batch.writes[0]).toMatchObject({
      op: 'create',
      entity: 'player',
      positions: ['DC'],
      // FE 05: a new contract runs to the active season's end.
      row: { contract_expiry: activeSave.activeSeason!.end_date },
    })
  })

  it('saves and opens a blank form from Save and add another', async () => {
    await render(Page)
    await startAdding('Jordan Pickford')
    await fillRatings()
    named('gridcell', 'GK, Goalkeeper').element().focus()
    await userEvent.keyboard(' ')
    await userEvent.click(named('button', 'Save and add another'))

    await expect.element(status()).toHaveTextContent('Jordan Pickford added.')
    await expectEmptyNameFocused()
    await expect.element(age()).toHaveValue(null)
    await expect.element(page.getByRole('rowheader', { name: 'Jordan Pickford' })).toBeVisible()

    // A namesake is announced too: the text has to change for that.
    const announced: string[] = []
    const observer = new MutationObserver(() => announced.push(status().element().textContent))
    observer.observe(status().element(), { childList: true, characterData: true, subtree: true })
    await userEvent.keyboard('Jordan Pickford')
    await fillRatings()
    named('gridcell', 'GK, Goalkeeper').element().focus()
    await userEvent.keyboard(' ')
    await userEvent.click(named('button', 'Save and add another'))
    await expectEmptyNameFocused()
    await vi.waitFor(() => expect(announced.at(-1)).toBe('Jordan Pickford added.'))
    observer.disconnect()
  })

  it('opens on the blank form, on Name, with no search', async () => {
    await render(Page)
    await userEvent.click(named('button', 'Add a player…'))

    await expectEmptyNameFocused()
    expect(formColumns()).toBe('side by side')
    expect(dialog().getByRole('combobox', { name: 'Find or add a player' }).query()).toBeNull()
    expect(dialog().getByText('Type a name.').query()).toBeNull()
    expect(dialog().getByRole('button', { name: 'Create a new player' }).query()).toBeNull()
  })

  it.each([
    ['Esc', () => userEvent.keyboard('{Escape}')],
    ['Cancel', () => userEvent.click(dialog().getByRole('button', { name: 'Cancel' }))],
    ['the X', () => userEvent.click(dialog().getByRole('button', { name: 'Close' }))],
  ])('closes on %s, dropping what was typed', async (_, leave) => {
    await render(Page)
    await startAdding('Jarrad')
    await leave()

    await expect.element(dialog()).not.toBeInTheDocument()
    await expect.element(named('button', 'Add a player…')).toHaveFocus()
    expect(store.sent).toHaveLength(0)

    await userEvent.click(named('button', 'Add a player…'))
    await expectEmptyNameFocused()
    await expect.element(status()).toHaveTextContent('')
  })

  describe('under a name already in the squad', () => {
    const name = () => named('textbox', 'Name')
    const warning = () => dialog().getByText(/already in the squad\. You can still add/)

    async function typeName(typed: string) {
      await userEvent.click(named('button', 'Add a player…'))
      await userEvent.fill(name(), typed)
    }

    /** Ratings and a position: what a player needs beyond a name. */
    async function fillRequired() {
      named('gridcell', 'GK, Goalkeeper').element().focus()
      await userEvent.keyboard(' ')
      await fillRatings()
    }

    const stored = (typed: string) =>
      activeSave.current!.document.players.filter((p) => p.name === typed)

    it('warns, and still saves', async () => {
      await render(Page)
      await typeName('Bob Baker')
      await expect.element(warning()).toBeVisible()
      await fillRequired()
      await userEvent.keyboard('{Enter}')

      await expect.element(dialog()).not.toBeInTheDocument()
      expect(stored('Bob Baker')).toHaveLength(2)
    })

    it('counts the player just added with Save and add another', async () => {
      await render(Page)
      await typeName('Nick Pope')
      await expect.element(warning()).not.toBeInTheDocument()
      await fillRequired()
      await userEvent.click(named('button', 'Save and add another'))
      await expect.element(status()).toHaveTextContent('Nick Pope added.')
      await expect.element(warning()).not.toBeInTheDocument()

      await userEvent.fill(name(), 'nick pope')
      await expect
        .element(warning())
        .toMatchTextContent(/^Nick Pope \(GK\) is already in the squad/)
      await fillRequired()
      await userEvent.click(named('button', 'Save and add another'))
      await expect.element(name()).toHaveValue('')
      expect([...stored('Nick Pope'), ...stored('nick pope')]).toHaveLength(2)
    })

    it('leaves out a player at another club', async () => {
      const players = activeSave.current!.document.players
      const elsewhere = player(crypto.randomUUID(), 'At Another Club')
      activeSave.current!.document.players = [...players, elsewhere]
      await render(Page)
      await typeName('At Another Club')
      await expect.element(name()).toHaveValue('At Another Club')
      await expect.element(warning()).not.toBeInTheDocument()
      activeSave.current!.document.players = players
    })
  })

  it('keeps the form open when the save refuses the player', async () => {
    await render(Page)
    await startAdding('Reload Refused')
    await fillRatings()
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}')
    activeSave.reloading = true
    await userEvent.keyboard('{Enter}')
    activeSave.reloading = false

    await expect
      .element(page.getByText('The save is reloading. Save again in a moment.'))
      .toBeVisible()
    await expect.element(named('button', 'Save player')).toHaveFocus()
    await expect.element(status()).toHaveTextContent('')
  })
})

/** A stored player put straight into the loaded save, as a load would give them. */
function stored(name: string, change: Partial<Player> = {}): Player {
  const doc = activeSave.current!.document
  const row = { ...player(doc.save.active_club_id!, name), version: 1, ...change }
  doc.players = [...doc.players, row]
  doc.player_positions = [...doc.player_positions, { player_id: row.id, slot_code: 'GK' }]
  return row
}

/** The fixture's 4-4-2, moved into the active club, with `slotted` first choice at `codes`. */
function inAFormation(slotted: Player, codes: readonly string[] = ['GK']): void {
  const doc = activeSave.current!.document
  const full = fullSave()
  const formation = { ...full.formations[0]!, club_id: doc.save.active_club_id!, version: 1 }
  const positions = full.formation_positions.map((fp) => ({ ...fp, version: 1 }))
  doc.formations = [...doc.formations, formation]
  doc.formation_positions = [...doc.formation_positions, ...positions]
  doc.depth_slots = [
    ...doc.depth_slots,
    ...codes.map((code) => ({
      id: crypto.randomUUID(),
      formation_position_id: positions.find((fp) => fp.slot_code === code)!.id,
      player_id: slotted.id,
      rank: 1,
      version: 1,
    })),
  ]
}

/** The editor, found by the player its summary strip names. */
const editor = (name: string) =>
  page.getByRole('dialog', { name: 'Edit player' }).filter({ hasText: name })
const confirm = (name: string) => page.getByRole('alertdialog', { name: `Delete ${name}?` })

describe('editing a player', () => {
  it('opens the player from their panel, and saves the change in place', async () => {
    const jordan = stored('Jordan Pickford')
    await render(Page)
    await openEditor('Jordan Pickford')
    const name = page.getByRole('textbox', { name: 'Name' })
    await expect.element(name).toHaveFocus()
    await expect.element(name).toHaveValue('Jordan Pickford')

    await userEvent.fill(age(), '33')
    await userEvent.click(named('button', 'Save changes'))

    await expect.element(editor('Jordan Pickford')).not.toBeInTheDocument()
    const row = page.getByRole('row').filter({ hasText: 'Jordan Pickford' })
    await expect.element(row.getByRole('cell').nth(0)).toHaveTextContent('33')
    expect(store.sent.at(-1)?.batch.writes).toEqual([
      expect.objectContaining({
        op: 'update',
        entity: 'player',
        row: expect.objectContaining({ id: jordan.id, age: 33, version: 1 }),
        positions: ['GK'],
      }),
    ])
  })

  it('gives no warning about a namesake', async () => {
    await render(Page)
    stored('Common Name')
    stored('Common Name', { age: 31 })
    await userEvent.click(named('button', 'Common Name').first())
    await userEvent.click(panel().getByRole('button', { name: 'Edit player…' }))
    await expect.element(named('textbox', 'Name')).toHaveValue('Common Name')
    // Past the frames a warning on opening would wait for.
    await new Promise((resolve) => setTimeout(resolve, 100))
    await expect.element(page.getByText(/already in the squad/)).not.toBeInTheDocument()
  })

  it('closes from its × without saving', async () => {
    stored('Cross Leaves')
    await render(Page)
    await openEditor('Cross Leaves')
    await userEvent.fill(age(), '30')
    await userEvent.click(named('button', 'Close'))
    await expect.element(editor('Cross Leaves')).not.toBeInTheDocument()
    const row = page.getByRole('row').filter({ hasText: 'Cross Leaves' })
    await expect.element(row.getByRole('cell').nth(0)).toHaveTextContent('24')
  })

  it('stays open when the save refuses the change', async () => {
    stored('Reload Kept')
    await render(Page)
    await openEditor('Reload Kept')
    activeSave.reloading = true
    await userEvent.click(named('button', 'Save changes'))
    activeSave.reloading = false
    await expect
      .element(page.getByText('The save is reloading. Save again in a moment.'))
      .toBeVisible()
    await expect.element(editor('Reload Kept')).toBeVisible()
  })

  it('closes on Esc without saving', async () => {
    stored('Esc Leaves')
    await render(Page)
    await openEditor('Esc Leaves')
    await userEvent.fill(age(), '30')
    await userEvent.keyboard('{Escape}')
    await expect.element(editor('Esc Leaves')).not.toBeInTheDocument()
    const row = page.getByRole('row').filter({ hasText: 'Esc Leaves' })
    await expect.element(row.getByRole('cell').nth(0)).toHaveTextContent('24')
  })

  it('refuses a first-team current ability above potential with the package’s message', async () => {
    stored('Too Good')
    await render(Page)
    await openEditor('Too Good')
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('{End}{Enter}')
    await expect
      .element(page.getByTestId('to-fix'))
      .toMatchTextContent("Current ability can't be higher than potential — 5★ against 4★.")
    await expect.element(editor('Too Good')).toBeVisible()
  })
})

describe('deleting a player', () => {
  it('is its own action, whose confirm says when they are in no depth slot', async () => {
    stored('Not Slotted')
    await render(Page)
    await openEditor('Not Slotted')
    await userEvent.click(named('button', 'Delete player…'))

    await expect.element(confirm('Not Slotted')).toBeVisible()
    await expect
      .element(confirm('Not Slotted'))
      .toHaveAccessibleDescription('Not Slotted is in no depth slots. This can’t be undone.')
    await expect
      .element(confirm('Not Slotted').getByRole('button', { name: 'Cancel' }))
      .toHaveFocus()
    await userEvent.click(confirm('Not Slotted').getByRole('button', { name: 'Cancel' }))
    await expect.element(confirm('Not Slotted')).not.toBeInTheDocument()
    await expect.element(editor('Not Slotted')).toBeVisible()
    await expect.element(page.getByRole('rowheader', { name: 'Not Slotted' })).toBeVisible()
  })

  it('names the depth slots they fill, and deletes those slots in the same batch', async () => {
    const gone = stored('Slotted Keeper')
    inAFormation(gone)
    const slot = activeSave.current!.document.depth_slots.find((s) => s.player_id === gone.id)!
    await render(Page)
    await userEvent.click(named('button', 'Slotted Keeper'))
    await userEvent.click(panel().getByRole('button', { name: 'Delete…' }))

    await expect
      .element(confirm('Slotted Keeper'))
      .toHaveAccessibleDescription(
        'Slotted Keeper is also taken out of 1 depth slot: 4-4-2 GK #1. This can’t be undone.',
      )
    await userEvent.click(named('button', 'Delete player'))

    await expect.element(confirm('Slotted Keeper')).not.toBeInTheDocument()
    await expect.element(panel()).toMatchTextContent('Pick a player')
    expect(page.getByRole('rowheader', { name: 'Slotted Keeper' }).query()).toBeNull()
    expect(store.sent.at(-1)?.batch.writes).toEqual([
      { op: 'delete', entity: 'depth_slot', id: slot.id, version: 1 },
      { op: 'delete', entity: 'player', id: gone.id, version: 1 },
    ])
    expect(activeSave.current!.document.depth_slots).toEqual([])
  })
})

describe('the delete confirm', () => {
  it('counts and names every depth slot the player fills', async () => {
    const twice = stored('Two Slots')
    inAFormation(twice, ['GK', 'DR'])
    await render(Page)
    await userEvent.click(named('button', 'Two Slots'))
    await userEvent.click(panel().getByRole('button', { name: 'Delete…' }))
    await expect
      .element(confirm('Two Slots'))
      .toHaveAccessibleDescription(
        'Two Slots is also taken out of 2 depth slots: 4-4-2 GK #1, 4-4-2 DR #1. This can’t be undone.',
      )
    await userEvent.click(named('button', 'Cancel'))
    const doc = activeSave.current!.document
    doc.depth_slots = doc.depth_slots.filter((slot) => slot.player_id !== twice.id)
  })
})

describe('a delete the save refuses', () => {
  it('keeps the confirm open, saying the save is reloading', async () => {
    stored('Reload Refused')
    await render(Page)
    await userEvent.click(named('button', 'Reload Refused'))
    await userEvent.click(panel().getByRole('button', { name: 'Delete…' }))
    activeSave.reloading = true
    await userEvent.click(named('button', 'Delete player'))
    activeSave.reloading = false

    await expect
      .element(confirm('Reload Refused').getByRole('alert'))
      .toHaveTextContent('The save is reloading. Delete again in a moment.')
    await expect.element(page.getByRole('rowheader', { name: 'Reload Refused' })).toBeVisible()
  })

  it('shows the package’s reasons in the confirm', async () => {
    const keeper = stored('Gap Below')
    const behind = stored('Ranked Third')
    inAFormation(keeper)
    // A slot ranked with a gap above it: any change to this save is refused.
    const doc = activeSave.current!.document
    const gk = doc.depth_slots.find((slot) => slot.player_id === keeper.id)!
    doc.depth_slots = [
      ...doc.depth_slots,
      { ...gk, id: crypto.randomUUID(), player_id: behind.id, rank: 3 },
    ]
    await render(Page)
    await userEvent.click(named('button', 'Gap Below'))
    await userEvent.click(panel().getByRole('button', { name: 'Delete…' }))
    await userEvent.click(named('button', 'Delete player'))

    await expect.element(confirm('Gap Below').getByRole('alert')).not.toBeEmptyDOMElement()
    await expect.element(page.getByRole('rowheader', { name: 'Gap Below' })).toBeVisible()
    doc.depth_slots = []
  })
})

describe('sorting by current ability', () => {
  it('groups first-team above youth, strongest first in each', async () => {
    const players = activeSave.current!.document.players
    activeSave.current!.document.players = []
    stored('Youth Star', { current_ability_stars: 4.5, current_ability_scale: 'youth' })
    stored('First Team Low', { current_ability_stars: 2, potential_floor: 2 })
    stored('Youth Low', { current_ability_stars: 1, current_ability_scale: 'youth' })
    stored('First Team High', { current_ability_stars: 4 })
    await render(Page)

    const sort = named('button', 'Current ability')
    const header = page.getByRole('columnheader', { name: 'Current ability' })
    await expect.element(header).not.toHaveAttribute('aria-sort')
    await userEvent.click(sort)
    await expect.element(header).toHaveAttribute('aria-sort', 'descending')
    expect(rowNames()).toEqual(['First Team High', 'First Team Low', 'Youth Star', 'Youth Low'])

    await userEvent.click(sort)
    await expect.element(header).not.toHaveAttribute('aria-sort')
    expect(rowNames()).toEqual(['Youth Star', 'First Team Low', 'Youth Low', 'First Team High'])
    activeSave.current!.document.players = players
  })
})

describe('registration tags', () => {
  /** Every tag's meaning, which no rating's name shares. */
  const TAG_MEANING = /^(Registered|Exempt|Counted)/
  const doc = () => activeSave.current!.document
  const playerNamed = (name: string) => doc().players.find((p) => p.name === name)!
  const foreign = () => panel().getByRole('combobox', { name: 'Counts as foreign' })
  let kept: typeof activeSave.current

  // A fresh, stored save of its own: earlier specs leave rows behind.
  beforeEach(() => {
    kept = activeSave.current
    const fresh = newSave()
    activeSave.current = {
      revision: 0,
      document: { ...fresh, players: fresh.players.map((row) => ({ ...row, version: 1 })) },
    }
  })
  afterEach(() => {
    activeSave.current = kept
  })

  it('shows each player’s tags, named by their meaning, and no F on an exempt player', async () => {
    Object.assign(playerNamed('Alan Able'), { counts_as_foreign: true })
    Object.assign(playerNamed('Bob Baker'), { age: 19, counts_as_foreign: true })
    doc().seasons[0]!.counts_u21 = false
    await render(Page)

    const alan = page.getByRole('row', { name: /Alan Able/ })
    const bob = page.getByRole('row', { name: /Bob Baker/ })
    await expect
      .element(alan.getByRole('img', { name: 'Registered and counts as foreign' }))
      .toHaveTextContent('F')
    await expect
      .element(bob.getByRole('img', { name: 'Exempt: under 21' }))
      .toHaveAttribute('title', 'Exempt: under 21')
    expect(bob.getByRole('img', { name: /foreign/ }).query()).toBeNull()
    expect(alan.getByRole('combobox').query()).toBeNull()
    expect(bob.getByRole('combobox').query()).toBeNull()
  })

  it('answers an unknown foreign status in the panel, and the row’s tag follows', async () => {
    Object.assign(playerNamed('Alan Able'), { counts_as_foreign: false })
    await render(Page)

    const bob = page.getByRole('row', { name: /Bob Baker/ })
    await expect
      .element(bob.getByRole('img', { name: 'Registered, and foreign status is unknown' }))
      .toHaveTextContent('F?')
    await userEvent.click(named('button', 'Bob Baker'))
    await expect.element(foreign()).toHaveValue('Unknown')
    await expect.element(panel()).toMatchTextContent('Unknown, so the foreign limit can’t be sure.')

    await userEvent.click(foreign())
    await userEvent.keyboard('yes{Enter}')

    await expect
      .element(bob.getByRole('img', { name: 'Registered and counts as foreign' }))
      .toBeVisible()
    await expect.element(panel()).toMatchTextContent('Uses a foreign place.')
    expect(playerNamed('Bob Baker').counts_as_foreign).toBe(true)
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0]!.batch.writes).toEqual([
      expect.objectContaining({
        op: 'update',
        entity: 'player',
        row: expect.objectContaining({ name: 'Bob Baker', counts_as_foreign: true }),
      }),
    ])
  })

  it('says an exempt player takes no foreign place', async () => {
    Object.assign(playerNamed('Bob Baker'), { age: 19 })
    doc().seasons[0]!.counts_u21 = false
    await render(Page)

    await userEvent.click(named('button', 'Bob Baker'))
    await expect.element(panel()).toMatchTextContent('Exempt: under 21: takes no foreign place.')
  })

  it('shows no tags and no select without an active season to measure', async () => {
    doc().clubs[0]!.active_season_id = null
    await render(Page)

    const bob = page.getByRole('row', { name: /Bob Baker/ })
    await expect.element(bob).toBeVisible()
    expect(bob.getByRole('img', { name: TAG_MEANING }).query()).toBeNull()
    await userEvent.click(named('button', 'Bob Baker'))
    await expect.element(panel()).toMatchTextContent('Bob Baker')
    expect(foreign().query()).toBeNull()
    expect(panel().getByText('Transfer plan').query()).toBeNull()
  })

  it('writes nothing when the same answer is picked again', async () => {
    await render(Page)

    await userEvent.click(named('button', 'Bob Baker'))
    await userEvent.click(foreign())
    await userEvent.keyboard('unk{Enter}')

    await expect.element(foreign()).toHaveValue('Unknown')
    expect(activeSave.saving).toBe('idle')
    expect(store.sent).toHaveLength(0)
  })

  it('leaves nothing behind once an unknown is answered No', async () => {
    Object.assign(playerNamed('Alan Able'), { counts_as_foreign: false })
    await render(Page)

    await userEvent.click(named('button', 'Bob Baker'))
    await userEvent.click(foreign())
    await userEvent.keyboard('no{Enter}')

    const bob = page.getByRole('row', { name: /Bob Baker/ })
    await expect.element(panel()).toMatchTextContent('Doesn’t use a foreign place.')
    expect(bob.getByRole('img', { name: TAG_MEANING }).query()).toBeNull()
    expect(playerNamed('Bob Baker').counts_as_foreign).toBe(false)
  })
})

/** Give a group its own stored fixture and restore the shared save afterwards. */
function useFreshSquadSave(prepare?: (bundle: SaveBundle) => void) {
  let kept: typeof activeSave.current
  const versionOne = <T extends object>(rows: T[]) => rows.map((row) => ({ ...row, version: 1 }))

  beforeEach(() => {
    kept = activeSave.current
    const fresh = newSave()
    const bundle = {
      ...fresh,
      save: { ...fresh.save, version: 1 },
      clubs: versionOne(fresh.clubs),
      seasons: versionOne(fresh.seasons),
      players: versionOne(fresh.players),
    }
    prepare?.(bundle)
    loadFixture(activeSave, bundle)
  })
  afterEach(() => {
    activeSave.current = kept
  })
}

describe('the table and its title line', () => {
  const doc = () => activeSave.current!.document
  const playerNamed = (name: string) => doc().players.find((p) => p.name === name)!
  useFreshSquadSave()

  it('has Figma’s columns, with no wage', async () => {
    inAFormation(playerNamed('Alan Able'))
    doc().clubs[0]!.active_formation_id = doc().formations.at(-1)!.id
    await render(Page)

    await expect.element(page.getByRole('columnheader', { name: 'Sell' })).toBeVisible()
    expect(
      page
        .getByRole('columnheader')
        .elements()
        .map((th) => th.textContent.trim()),
    ).toEqual([
      'Name',
      'Age',
      'Positions',
      'Current ability',
      'Potential',
      'Depth chart · 4-4-2',
      'Sell',
    ])
    // Each band's heading spans the whole row.
    const band = document.querySelector<HTMLTableCellElement>('th[scope="rowgroup"]')!
    expect(band.colSpan).toBe(7)
    doc().clubs[0]!.active_formation_id = null
  })

  it('counts the players, the registered and the sell list', async () => {
    Object.assign(playerNamed('Bob Baker'), { age: 19 })
    doc().seasons[0]!.counts_u21 = false
    await render(Page)
    await expect.element(page.getByText('2 players · 1 registered')).toBeVisible()

    await userEvent.click(named('button', 'Sell Alan Able'))
    await expect
      .element(page.getByText('2 players · 1 registered · 1 on the sell list'))
      .toBeVisible()
  })

  it('says when a potential is fixed, with no headroom', async () => {
    Object.assign(playerNamed('Alan Able'), {
      current_ability_scale: 'youth',
      potential_floor: 3.5,
      potential_ceiling: 3.5,
    })
    await render(Page)

    await userEvent.click(named('button', 'Alan Able'))
    await expect.element(panel()).toMatchTextContent('3.5: no headroom')
    await userEvent.click(named('button', 'Bob Baker'))
    await expect.element(panel()).toMatchTextContent('3–4')
    await expect.element(panel()).not.toMatchTextContent('headroom')
  })
})

describe('the Sell toggle', () => {
  const sell = (name: string) => named('button', `Sell ${name}`)
  const doc = () => activeSave.current!.document
  const playerNamed = (name: string) => doc().players.find((p) => p.name === name)!

  useFreshSquadSave()

  it('puts a player on the active season’s plan, starting the plan in the same batch', async () => {
    await render(Page)
    await expect.element(sell('Alan Able')).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(sell('Alan Able'))

    await expect.element(sell('Alan Able')).toHaveAttribute('aria-pressed', 'true')
    expect(doc().transfer_plans).toEqual([
      expect.objectContaining({ season_id: activeSave.activeSeason!.id }),
    ])
    expect(doc().transfer_plan_sales).toEqual([
      expect.objectContaining({ player_id: playerNamed('Alan Able').id, priority: 'medium' }),
    ])
    const writes = store.sent.at(-1)!.batch.writes
    expect(writes.map((w) => `${w.op} ${w.entity}`)).toEqual([
      'create transfer_plan',
      'create transfer_plan_sale',
    ])
  })

  it('takes the player off again, keeping the plan', async () => {
    await render(Page)
    await userEvent.click(sell('Alan Able'))
    await expect.element(sell('Alan Able')).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(sell('Alan Able'))

    await expect.element(sell('Alan Able')).toHaveAttribute('aria-pressed', 'false')
    expect(doc().transfer_plan_sales).toEqual([])
    expect(doc().transfer_plans).toHaveLength(1)
  })
})

describe('signing a player', () => {
  const doc = () => activeSave.current!.document
  useFreshSquadSave((bundle) => {
    const planId = crypto.randomUUID()
    bundle.transfer_plans = [
      { id: planId, season_id: bundle.clubs[0]!.active_season_id!, notes: null, version: 1 },
    ]
    bundle.transfer_plan_targets = [
      {
        id: crypto.randomUUID(),
        plan_id: planId,
        name: 'Marc Guéhi',
        position_group: 'Centre-Back',
        in_possession_role: null,
        priority: 'medium',
        notes: null,
        expected_wage_amount: null,
        expected_wage_period: null,
        signed_at: null,
        signed_player_id: null,
        version: 1,
      },
    ]
  })

  it('adds the signed target to the squad', async () => {
    await render(Page)

    await userEvent.click(named('button', 'Sign a player…'))
    await userEvent.keyboard('marc{Enter}')
    await submitWithRatings()

    await expect.element(named('button', 'Marc Guéhi')).toBeVisible()
    const signed = doc().players.find((p) => p.name === 'Marc Guéhi')!
    expect(signed.club_id).toBe(activeSave.activeClub!.id)
    expect(doc().transfer_plan_targets[0]!.signed_player_id).toBe(signed.id)
  })
})

describe('arriving from an import', () => {
  it('shows the import’s result once, until dismissed', async () => {
    showNoticeOnArrival('0 updated, 2 added, 0 unchanged, 0 not imported')
    const screen = await render(Page)

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('Imported: 0 updated, 2 added, 0 unchanged, 0 not imported. ×')
    await page.getByRole('button', { name: 'Dismiss the import notice' }).click()
    await expect.element(page.getByRole('status')).not.toBeInTheDocument()

    screen.unmount()
    await render(Page)
    await expect.element(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect(document.querySelector('[role="status"]')).toBeNull()
  })
})

describe('the bands, tabs and filter', () => {
  const tab = (name: RegExp) => page.getByRole('tab', { name })
  let kept: typeof activeSave.current

  // A fresh save of a keeper, a striker and an unplaced player.
  beforeEach(() => {
    kept = activeSave.current
    const fresh = newSave()
    activeSave.current = { revision: 0, document: { ...fresh, players: [], player_positions: [] } }
    stored('Gary Keeper')
    const striker = stored('Sam Striker')
    stored('No Place')
    const doc = activeSave.current.document
    doc.player_positions = [
      { player_id: doc.players[0]!.id, slot_code: 'GK' },
      { player_id: striker.id, slot_code: 'STL' },
    ]
  })
  afterEach(() => {
    activeSave.current = kept
  })

  it('groups the table by band, keeper first and the unplaced last', async () => {
    await render(Page)
    await expect.element(page.getByRole('row', { name: /^Goalkeepers/ })).toBeVisible()
    expect(rowNames()).toEqual(['Gary Keeper', 'Sam Striker', 'No Place'])
    await expect.element(page.getByRole('row', { name: /^No position/ })).toBeVisible()
    await expect.element(tab(/^All/)).toHaveAttribute('aria-selected', 'true')
    await expect.element(tab(/^Attackers/)).toHaveTextContent('Attackers · 1')
  })

  it('shows one band from its tab, and moves between tabs by arrow key', async () => {
    await render(Page)
    await userEvent.click(tab(/^Attackers/))
    expect(rowNames()).toEqual(['Sam Striker'])

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab(/^Sell list/)).toHaveFocus()
    await expect
      .element(page.getByText('Nobody is on the sell list. Press Sell on a player to add them.'))
      .toBeVisible()
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(tab(/^All/)).toHaveFocus()
    await userEvent.keyboard('{End}')
    await expect.element(tab(/^Sell list/)).toHaveAttribute('aria-selected', 'true')
    await userEvent.keyboard('{Home}{ArrowLeft}')
    await expect.element(tab(/^Sell list/)).toHaveFocus()
    await userEvent.keyboard('{Enter}')
  })

  it('filters by name, and says when nobody matches', async () => {
    await render(Page)
    await userEvent.fill(page.getByRole('searchbox', { name: 'Find a player' }), 'sam')
    expect(rowNames()).toEqual(['Sam Striker'])
    await userEvent.fill(page.getByRole('searchbox', { name: 'Find a player' }), 'zz ')
    await expect.element(page.getByText('No player matches “zz”.')).toBeVisible()
  })
})

describe('the filters', () => {
  const filtersButton = () => page.getByRole('button', { name: /^Filters/ })
  const filterPanel = () => page.getByRole('dialog', { name: 'Filters' })
  useFreshSquadSave()

  beforeEach(() => {
    stored('Ian Injured', { availability: 'injured' })
    stored('Lou Loanee', { ownership: 'on_loan' })
  })

  it('narrows the list from the panel, and shows the pick as a chip', async () => {
    await render(Page)
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))

    expect(rowNames()).toEqual(['Ian Injured'])
    await expect.element(filterPanel()).toMatchTextContent('Showing 1 of 4 players')
    await userEvent.click(filterPanel().getByRole('button', { name: 'Done' }))
    await expect.element(filterPanel()).not.toBeInTheDocument()

    await expect.element(filtersButton()).toHaveTextContent('Filters · 1')
    await expect.element(page.getByText('Availability: Injured')).toBeVisible()
    await expect.element(page.getByText('Showing 1 of 4 players')).toBeVisible()
    await expect.element(page.getByRole('tab', { name: /^All/ })).toHaveTextContent('All · 1')

    await userEvent.click(named('button', 'Remove Availability: Injured'))
    expect(rowNames()).toHaveLength(4)
    expect(page.getByText('Showing 1 of 4 players').query()).toBeNull()
  })

  it('says when nothing matches, and clears every filter from there', async () => {
    await render(Page)
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))
    await userEvent.click(filterPanel().getByRole('button', { name: 'On loan', exact: true }))
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByText('No players match these filters')).toBeVisible()
    await expect
      .element(page.getByText('Nobody in the squad is injured and on loan.', { exact: false }))
      .toBeVisible()
    // Figma keeps the table's header row above the empty state.
    await expect
      .element(page.getByRole('table'))
      .toMatchTextContent('No players match these filters')
    await expect.element(page.getByRole('columnheader', { name: 'Name' })).toBeVisible()
    await userEvent.click(named('button', 'Clear all filters'))
    expect(rowNames()).toHaveLength(4)
    expect(filtersButton().element().textContent.trim()).toBe('Filters')
  })

  it('says when the picked player is hidden by the filters', async () => {
    await render(Page)
    await userEvent.click(named('button', 'Lou Loanee'))
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))
    await userEvent.keyboard('{Escape}')

    await expect
      .element(panel())
      .toHaveTextContent('Pick a player to see them here. Lou Loanee is hidden by the filters.')
    expect(panel().getByRole('button', { name: 'Edit player…' }).query()).toBeNull()

    await userEvent.click(named('button', 'Remove Availability: Injured'))
    await expect.element(panel().getByRole('button', { name: 'Edit player…' })).toBeVisible()
  })

  it('finds the unassigned in the active formation, and takes a pick back off', async () => {
    const doc = activeSave.current!.document
    inAFormation(doc.players.find((p) => p.name === 'Alan Able')!)
    doc.clubs[0]!.active_formation_id = doc.formations.at(-1)!.id
    await render(Page)
    await userEvent.click(filtersButton())
    const unassigned = filterPanel().getByRole('button', { name: 'Unassigned in 4-4-2' })

    await userEvent.click(unassigned)
    expect(rowNames()).not.toContain('Alan Able')
    expect(rowNames()).toHaveLength(3)
    await userEvent.click(unassigned)
    expect(rowNames()).toHaveLength(4)
  })

  it('keeps a registration pick once the season and its Sell list are gone', async () => {
    await render(Page)
    await userEvent.click(page.getByRole('tab', { name: /^Sell list/ }))
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Foreign (F)' }))
    await userEvent.keyboard('{Escape}')
    activeSave.current!.document.clubs[0]!.active_season_id = null

    await expect
      .element(page.getByText('Nobody in this tab is foreign. Remove a filter, or clear them all.'))
      .toBeVisible()
  })

  it('names the tab and the search when nothing matches', async () => {
    await render(Page)
    await userEvent.click(page.getByRole('tab', { name: /^Goalkeepers/ }))
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))
    await userEvent.keyboard('{Escape}')
    await userEvent.type(page.getByRole('searchbox', { name: 'Find a player' }), 'zz')

    await expect
      .element(page.getByText('Nobody in Goalkeepers is injured and named “zz”.', { exact: false }))
      .toBeVisible()
  })

  it('sets position and ability from the panel, and clears them from the chips', async () => {
    await render(Page)
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('gridcell', { name: /^GK,/ }))
    filterPanel().getByRole('slider', { name: 'Current ability', exact: true }).element().focus()
    await userEvent.keyboard('4')
    await userEvent.click(filterPanel().getByRole('switch', { name: 'Youth scale' }))
    filterPanel().getByRole('slider', { name: 'Potential', exact: true }).element().focus()
    await userEvent.keyboard('3')
    await userEvent.keyboard('{Escape}')

    await expect.element(filtersButton()).toHaveTextContent('Filters · 3')
    await userEvent.click(page.getByRole('button', { name: 'Clear all', exact: true }))
    expect(filtersButton().element().textContent.trim()).toBe('Filters')
  })

  it('clears every filter from the panel’s header, and keeps it open', async () => {
    await render(Page)
    await userEvent.click(filtersButton())
    await expect
      .element(filterPanel().getByRole('group', { name: 'Positions' }))
      .toMatchTextContent('Any of the picked positions.')
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))
    await userEvent.click(filterPanel().getByRole('button', { name: 'Owned' }))
    await expect.element(filtersButton()).toHaveTextContent('Filters · 2')

    await userEvent.click(filterPanel().getByRole('button', { name: 'Clear all' }))
    expect(rowNames()).toHaveLength(4)
    await expect.element(filterPanel()).toBeVisible()
  })

  // Decided for FA 12: the filters reset on leaving the screen and never enter the URL.
  it('starts with no filters each time the screen opens', async () => {
    const first = await render(Page)
    await userEvent.click(filtersButton())
    await userEvent.click(filterPanel().getByRole('button', { name: 'Injured', exact: true }))
    await userEvent.keyboard('{Escape}')
    await first.unmount()

    await render(Page)
    expect(filtersButton().element().textContent.trim()).toBe('Filters')
    expect(rowNames()).toHaveLength(4)
  })

  it('offers only the groups the save can answer', async () => {
    const doc = activeSave.current!.document
    inAFormation(doc.players[0]!)
    doc.clubs[0]!.active_formation_id = doc.formations.at(-1)!.id
    doc.clubs[0]!.active_season_id = null
    await render(Page)
    await userEvent.click(filtersButton())

    await expect
      .element(filterPanel().getByRole('button', { name: 'Unassigned in 4-4-2' }))
      .toBeVisible()
    expect(filterPanel().getByRole('group', { name: 'Registration' }).query()).toBeNull()
    expect(
      filterPanel()
        .getByRole('button', { name: /^Contract ends/ })
        .query(),
    ).toBeNull()

    doc.clubs[0]!.active_formation_id = null
    await expect
      .element(filterPanel().getByRole('group', { name: 'Depth & contract' }))
      .not.toBeInTheDocument()
  })
})

describe('the player panel', () => {
  it('asks for a pick until a player is picked, then shows them', async () => {
    stored('Panel Keeper', { age: null, nationality: 'GB-ENG' })
    await render(Page)
    await expect.element(panel()).toMatchTextContent('Pick a player to see their depth chart')

    await userEvent.click(named('button', 'Panel Keeper'))
    await expect.element(named('button', 'Panel Keeper')).toHaveAttribute('aria-pressed', 'true')
    await expect.element(panel()).toMatchTextContent('Age unknown · GK · England')
    await expect.element(panel()).toMatchTextContent('The club has no formation yet.')
    await expect
      .element(panel().getByRole('link', { name: 'Open in depth chart' }))
      .toHaveAttribute('href', '/')
  })

  it('lists every depth slot, and the active formation’s in the table', async () => {
    const keeper = stored('Chart Keeper')
    const spare = stored('Spare Keeper')
    inAFormation(keeper)
    const doc = activeSave.current!.document
    doc.clubs[0]!.active_formation_id = doc.formations.at(-1)!.id
    const first = doc.depth_slots.find((s) => s.player_id === keeper.id)!
    const backup = stored('Backup Keeper')
    doc.depth_slots = [
      ...doc.depth_slots,
      { ...first, id: crypto.randomUUID(), player_id: backup.id, rank: 2 },
    ]
    await render(Page)

    const row = page.getByRole('row').filter({ hasText: 'Chart Keeper' })
    await expect
      .element(page.getByRole('columnheader', { name: 'Depth chart · 4-4-2' }))
      .toBeVisible()
    await expect.element(row).toMatchTextContent('#1 GK')
    await expect
      .element(page.getByRole('row').filter({ hasText: 'Spare Keeper' }))
      .toMatchTextContent('Unassigned in 4-4-2')

    await userEvent.click(named('button', 'Chart Keeper'))
    await expect.element(panel()).toMatchTextContent('4-4-2 #1 GK First choice')
    await userEvent.click(named('button', 'Backup Keeper'))
    await expect.element(panel()).toMatchTextContent('4-4-2 #2 GK Cover')
    await userEvent.click(named('button', 'Spare Keeper'))
    await expect.element(panel()).toMatchTextContent('Unassigned in 4-4-2. Natural at GK.')
    // Alan Able has no positions to be natural at.
    await userEvent.click(named('button', 'Alan Able'))
    await expect.element(panel()).toMatchTextContent('Unassigned in 4-4-2. Open in depth chart')

    doc.depth_slots = doc.depth_slots.filter(
      (slot) => slot.player_id !== keeper.id && slot.player_id !== backup.id,
    )
    doc.players = doc.players.filter((p) => p.id !== spare.id && p.id !== backup.id)
    doc.clubs[0]!.active_formation_id = null
  })
})

describe('selling from the panel', () => {
  useFreshSquadSave()

  it('puts the player on the sell list, and the row and counts follow', async () => {
    await render(Page)
    await userEvent.click(named('button', 'Alan Able'))
    await userEvent.click(panel().getByRole('button', { name: 'Sell' }))

    await expect
      .element(panel().getByRole('button', { name: 'On the sell list' }))
      .toHaveAttribute('aria-pressed', 'true')
    // The check is the toggle's icon, not a ✓ in its name.
    expect(
      panel().getByRole('button', { name: 'On the sell list' }).element().querySelector('svg'),
    ).not.toBeNull()
    await expect.element(panel()).toMatchTextContent('Listed in the')
    await expect.element(named('button', 'Sell Alan Able')).toHaveAttribute('aria-pressed', 'true')
    await expect
      .element(page.getByText('2 players · 2 registered · 1 on the sell list'))
      .toBeVisible()
    await userEvent.click(page.getByRole('tab', { name: /^Sell list/ }))
    expect(rowNames()).toEqual(['Alan Able'])
  })
})

describe('on a phone', () => {
  const sheet = () => page.getByRole('dialog')

  beforeEach(() => page.viewport(390, 844))
  useFreshSquadSave()

  it('lists cards instead of the table, and opens the player in a sheet', async () => {
    const keeper = stored('Phone Keeper')
    inAFormation(keeper)
    const doc = activeSave.current!.document
    doc.clubs[0]!.active_formation_id = doc.formations.at(-1)!.id
    await render(Page)
    await expect
      .element(page.getByRole('listitem').filter({ hasText: 'Phone Keeper' }))
      .toMatchTextContent('#1 GK')

    await expect.element(page.getByRole('heading', { name: /^Goalkeepers/ })).toBeVisible()
    expect(page.getByRole('table').query()).toBeNull()
    expect(page.getByRole('complementary').query()).toBeNull()

    await userEvent.click(named('button', 'Phone Keeper'))
    await expect.element(sheet()).toMatchTextContent('Age 24 · GK')
    await userEvent.keyboard('{Escape}')
    await expect.element(sheet()).not.toBeInTheDocument()
    await userEvent.click(named('button', 'Phone Keeper'))
    await userEvent.click(sheet().getByRole('button', { name: 'Edit player…' }))
    await expect.element(editor('Phone Keeper')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(editor('Phone Keeper')).not.toBeInTheDocument()

    await userEvent.click(named('button', 'Phone Keeper'))
    await userEvent.click(sheet().getByRole('button', { name: 'Delete…' }))
    await expect.element(confirm('Phone Keeper')).toMatchTextContent('4-4-2 GK #1')
    await userEvent.click(named('button', 'Delete player'))
    await expect.element(confirm('Phone Keeper')).not.toBeInTheDocument()
    expect(named('button', 'Phone Keeper').query()).toBeNull()
  })

  it('opens the filters in a sheet', async () => {
    stored('Ian Injured', { availability: 'injured' })
    await render(Page)
    await userEvent.click(page.getByRole('button', { name: /^Filters/ }))
    const filters = page.getByRole('dialog', { name: 'Filters' })
    await userEvent.click(filters.getByRole('button', { name: 'Injured', exact: true }))
    expect(filters.getByRole('button', { name: 'Done' }).query()).toBeNull()
    await userEvent.click(filters.getByRole('button', { name: 'Show 1 player' }))

    await expect.element(filters).not.toBeInTheDocument()
    await expect.element(page.getByText('Availability: Injured')).toBeVisible()
    await expect
      .element(page.getByRole('listitem').filter({ hasText: 'Ian Injured' }))
      .toBeVisible()
    expect(page.getByRole('listitem').filter({ hasText: 'Alan Able' }).query()).toBeNull()
  })

  it('closes the filter sheet with Escape', async () => {
    await render(Page)
    await userEvent.click(page.getByRole('button', { name: /^Filters/ }))
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument()
  })

  it('shows no tags and no Sell without an active season', async () => {
    const doc = activeSave.current!.document
    doc.players = doc.players.slice(0, 1)
    doc.clubs[0]!.active_season_id = null
    await render(Page)

    await expect.element(page.getByText('1 player', { exact: true })).toBeVisible()
    await userEvent.click(named('button', 'Actions for Alan Able'))
    await expect.element(page.getByRole('menuitem', { name: 'Edit player…' })).toBeVisible()
    expect(page.getByRole('menuitem', { name: 'Sell' }).query()).toBeNull()
    expect(page.getByRole('img', { name: /^Registered/ }).query()).toBeNull()
    await userEvent.keyboard('{Escape}')
  })

  it('fits a card’s menu on a 320px screen', async () => {
    await page.viewport(320, 844)
    stored('Menu Keeper')
    await render(Page)
    await userEvent.click(named('button', 'Actions for Menu Keeper'))

    expectMenuFitsPhone()
    await userEvent.keyboard('{Escape}')
  })

  it('edits and sells from a card’s menu', async () => {
    stored('Menu Keeper')
    await render(Page)

    await userEvent.click(named('button', 'Actions for Menu Keeper'))
    await userEvent.click(page.getByRole('menuitem', { name: 'Sell' }))
    await expect.element(page.getByText(/1 on the sell list/)).toBeVisible()
    await userEvent.click(named('button', 'Actions for Menu Keeper'))
    await expect
      .element(page.getByRole('menuitem', { name: 'Remove from sell list' }))
      .toBeVisible()
    await userEvent.click(page.getByRole('menuitem', { name: 'Edit player…' }))
    await expect.element(editor('Menu Keeper')).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(editor('Menu Keeper')).not.toBeInTheDocument()
  })
})
