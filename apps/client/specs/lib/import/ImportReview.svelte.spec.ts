// The import review (ADR 0016 §§1, 3, 5, 9) in real Chromium: the list's
// keyboard contract, the tick, the diff and Keep, the CA/PA statement, and a
// commit that waits and locks (ADR 0014 §8).
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { type ConflictRow, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { session } from '#lib/auth/session.svelte.ts'
import ImportReview from '#lib/import/ImportReview.svelte'
import type { ActiveSave, ImportOutcome } from '#lib/save/active-save.svelte.ts'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { addFormation } from '#lib/formations/edits.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { fileRows, raw } from './testing/club'
import { id } from '#specs/fixtures/utils.ts'
import { storedSave } from '#specs/fixtures/storedSave.ts'
import { loaded } from '#specs/fixtures/loaded.ts'
import { squad } from '#specs/fixtures/squad.ts'

/** Five rows: an update, an unchanged match, an add, an ambiguous row and a rejected one. */
const FILE = {
  name: 'squad.csv',
  rows: fileRows(
    raw('Alan Able', { age: 25, current_ability_stars: 2.5 }),
    raw('Solo Guy'),
    raw('New Boy'),
    raw('solo guy'),
    raw('Broken', { age: -3 }),
  ),
}

async function renderReview(outcomes: ImportOutcome[] = [{ outcome: 'applied' }]) {
  const save = loaded(squad())
  const importBatch = vi.spyOn(save, 'importBatch')
  for (const outcome of outcomes) {
    importBatch.mockResolvedValueOnce(outcome)
  }
  const oncommitted = vi.fn()
  const onstartagain = vi.fn()
  await render(ImportReview, { file: FILE, save, oncommitted, onstartagain })
  return { save, importBatch, oncommitted, onstartagain }
}

const list = () => page.getByRole('listbox', { name: 'Rows in the file' })
const activeOption = () =>
  document.getElementById(list().element().getAttribute('aria-activedescendant')!)!
const activeName = () => activeOption().querySelector('.name')!.textContent
/** The one element with `role` comes to hold `text`. */
const shows = (role: string, text: string) =>
  vi.waitFor(() => expect(document.querySelector(`[role="${role}"]`)?.textContent).toContain(text))
const importButton = () => page.getByRole('button', { name: /^(Import|Retry|Importing…)$/ })
/** A Review Row as `☑ name pill`: ☑ when it has the tick, ☐ when it hasn't. */
const rowText = (o: Element) =>
  `${o.querySelector('.tick svg') ? '☑' : '☐'} ${o.querySelector('.name')!.textContent} ${o.querySelector('.badge')!.textContent!.trim()}`
const optionTexts = () => [...list().element().querySelectorAll('[role="option"]')].map(rowText)
/** `element` is inside the detail pane. */
const detailHas = (element: Element | null) =>
  page
    .getByRole('region', { name: /Row \d+ of \d+/ })
    .element()
    .contains(element)
/** The changes table's rows, as text. */
const changeRows = () =>
  [
    ...page
      .getByRole('table', { name: /^\d+ changes?$/ })
      .element()
      .querySelectorAll('tr'),
  ].map((r) => r.textContent!.replace(/\s+/g, ' ').trim())
/** Open *Correct this row*, where the row's fields are. */
const correctThisRow = () => page.getByRole('button', { name: 'Correct this row' }).click()
/** A Resolve all… action, whose name ends in its count. */
const menuItem = (label: string) =>
  page.getByRole('menuitem', { name: new RegExp(`^${label} \\d+$`) })
const trigger = () => page.getByRole('button', { name: 'Resolve all…' })
/** Apply a Resolve all… action. */
const choose = async (label: string) => {
  await trigger().click()
  await menuItem(label).click()
}
const tabNames = () =>
  page
    .getByRole('tab')
    .elements()
    .map((t) => t.textContent!.replace(/\s+/g, ' ').trim())

describe('the list of rows', () => {
  it('shows every row in file order with a badge, ! on those that need a decision', async () => {
    await renderReview()

    expect(optionTexts()).toEqual([
      '☑ Alan Able update · 2',
      '☑ Solo Guy ! ambiguous',
      '☑ New Boy add',
      '☑ solo guy ! ambiguous',
      '☑ Broken ! won’t import',
    ])
    // Row number, name, the file's current ability as stars, and the pill.
    expect(
      list().element().querySelector('[role="option"]')!.textContent!.replace(/\s+/g, ' ').trim(),
    ).toBe('1 Alan Able 2.5 FT update · 2')
  })

  it('is headed by where the file came from, with tabs counting each kind of row', async () => {
    await renderReview()

    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent('Review import')
    await expect
      .element(page.getByText('squad.csv · 5 rows, in the order the file lists them'))
      .toBeVisible()
    expect(tabNames()).toEqual([
      'All · 5',
      '! Needs you · 3',
      'Updates · 1',
      'Adds · 1',
      'Unchanged · 0',
      'Not imported · 1',
    ])
  })

  it('shows only the chosen tab’s rows, with ←→ moving between the tabs', async () => {
    await renderReview()

    await page.getByRole('tab', { name: /Needs you/ }).click()
    expect(optionTexts()).toEqual([
      '☑ Solo Guy ! ambiguous',
      '☑ solo guy ! ambiguous',
      '☑ Broken ! won’t import',
    ])
    // The active row wasn't on the tab, so its first row is.
    expect(activeName()).toBe('Solo Guy')
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(activeName()).toBe('solo guy')

    page
      .getByRole('tab', { name: /Needs you/ })
      .element()
      .focus()
    // Keys the tabs don't use do nothing.
    await userEvent.keyboard('x{ArrowRight}')
    expect(document.activeElement!.textContent).toContain('Updates')
    expect(optionTexts()).toEqual(['☑ Alan Able update · 2'])
    await userEvent.keyboard('{ArrowRight}{ArrowRight}')
    expect(optionTexts()).toEqual([])
    await expect.element(page.getByText('No rows on this tab.')).toBeVisible()
    // Nothing on the tab to tick or open.
    list().element().focus()
    await userEvent.keyboard('{ }{Enter}')
    expect(document.activeElement).toBe(list().element())
    expect(page.getByRole('tab', { name: /Not imported/ }).element().textContent).toContain('· 1')
  })

  it('keeps a row you answer in view until you move off it', async () => {
    await renderReview()
    await page.getByRole('tab', { name: /Updates/ }).click()
    list().element().focus()

    await userEvent.keyboard('{ }')

    // Off the tab now, but still there, still active.
    expect(page.getByRole('tab', { name: /Updates/ }).element().textContent).toContain('· 0')
    expect(optionTexts()).toEqual(['☐ Alan Able not imported'])
    expect(activeName()).toBe('Alan Able')
    await page.getByRole('tab', { name: /^All/ }).click()
    await page.getByRole('tab', { name: /Updates/ }).click()
    expect(optionTexts()).toEqual([])
  })

  it('goes to the Needs you tab when ! jumps to a row the tab hides', async () => {
    await renderReview()
    await page.getByRole('tab', { name: /Adds/ }).click()

    list().element().focus()
    await userEvent.keyboard('!')

    expect(activeName()).toBe('solo guy')
    expect(
      page
        .getByRole('tab', { name: /Needs you/ })
        .element()
        .getAttribute('aria-selected'),
    ).toBe('true')
  })

  it('is one Tab stop, moved with ↑ ↓ Home End, the detail pane following', async () => {
    await renderReview()
    expect(list().element().getAttribute('tabindex')).toBe('0')
    expect(list().element().querySelectorAll('[tabindex="0"]')).toHaveLength(0)

    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(activeName()).toBe('New Boy')
    await expect.element(page.getByRole('region', { name: 'New Boy Row 3 of 5' })).toBeVisible()
    await userEvent.keyboard('{End}{ArrowDown}')
    expect(activeName()).toBe('Broken')
    await userEvent.keyboard('{Home}{ArrowUp}{x}')
    expect(activeName()).toBe('Alan Able')
    expect(activeOption().getAttribute('aria-selected')).toBe('true')
  })

  it('ticks and unticks the active row with Space', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{ArrowDown}{ }')

    expect(rowText(activeOption())).toMatch(/^☐/)
    expect(activeOption().textContent).toContain('not imported')
    // Unticking one of two rows on one player unblocks the other.
    expect(document.getElementById('import-row-3')!.textContent).toContain('update · 1')
    await expect.element(page.getByRole('checkbox', { name: 'Import this row' })).not.toBeChecked()
  })

  it('jumps with ! to the next row that needs a decision, wrapping', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('!')
    expect(activeName()).toBe('Solo Guy')
    await userEvent.keyboard('!!')
    expect(activeName()).toBe('Broken')
    await userEvent.keyboard('!')
    expect(activeName()).toBe('Solo Guy')
  })

  it('stays put on ! when nothing needs a decision', async () => {
    await renderReview()
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }{ArrowDown}{ArrowDown}{ }{ArrowDown}{ }{Home}')

    await userEvent.keyboard('!')

    expect(activeName()).toBe('Alan Able')
  })

  it('moves focus into the detail pane on Enter or →, and back on Esc', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{Enter}')
    expect(document.activeElement).toBe(
      page.getByRole('checkbox', { name: 'Import this row' }).element(),
    )
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement).toBe(list().element())
    await userEvent.keyboard('{ArrowRight}')
    expect(document.activeElement).toBe(
      page.getByRole('checkbox', { name: 'Import this row' }).element(),
    )
  })

  it('leaves Esc to a control in the pane that handled it', async () => {
    await renderReview()
    list().element().focus()
    await userEvent.keyboard('{Enter}')
    const box = page.getByRole('checkbox', { name: 'Import this row' }).element()
    box.addEventListener('keydown', (event) => event.preventDefault())

    await userEvent.keyboard('{Escape}')

    expect(document.activeElement).toBe(box)
  })

  it('makes a clicked row the active one and keeps focus on the list', async () => {
    await renderReview()

    await page.getByRole('option', { name: /New Boy/ }).click()

    expect(activeName()).toBe('New Boy')
    expect(document.activeElement).toBe(list().element())
  })
})

describe('the detail pane', () => {
  it('ticks the row with Import this row, the one way to leave it out', async () => {
    await renderReview()

    await page.getByRole('checkbox', { name: 'Import this row' }).click()
    expect(activeOption().textContent).toContain('not imported')
    await page.getByRole('checkbox', { name: 'Import this row' }).click()
    expect(activeOption().textContent).toContain('update · 2')
  })

  it('heads the row with its nation, age and positions, and where it is in the file', async () => {
    await renderRows(raw('Alan Able', { age: 25, nationality: 'GB-WLS', positions: ['ST'] }))

    const head = document.querySelector('.row-head')!.textContent!.replace(/\s+/g, ' ').trim()
    expect(head).toBe('Alan Able WAL 25 · ST (C) Row 1 of 1 Import this row')
  })

  it('heads a row with no nation or age with its positions alone, and counts one match as one', async () => {
    await renderRows(
      raw('Alan Able', { positions: ['ST'], current_ability_stars: 2, potential_ceiling: 5 }),
    )

    const head = document.querySelector('.row-head')!.textContent!.replace(/\s+/g, ' ').trim()
    expect(head).toBe('Alan Able ST (C) Row 1 of 1 Import this row')
    await expect
      .element(
        page.getByText(
          '1 other field matches your squad. Fields the file leaves empty are never cleared.',
        ),
      )
      .toBeVisible()
  })

  it('heads a row with no positions with what it has', async () => {
    await renderRows(raw('Alan Able', { age: 25, positions: [] }))

    const head = document.querySelector('.row-head')!.textContent!.replace(/\s+/g, ' ').trim()
    expect(head).toBe('Alan Able 25 Row 1 of 1 Import this row')
  })

  it('names an update’s target and lists only the changes, flagging a drop', async () => {
    await renderReview()

    await expect.element(page.getByText('Imports as: Alan Able (matched by name)')).toBeVisible()
    await expect.element(page.getByText('2 changes')).toBeVisible()
    expect(changeRows()).toEqual([
      'Player field Current squad to Import file Keep',
      'Current ability 3 FT 2.5 FT ↓ lower than now Keep 3 FT',
      'Age 24 25 Keep 24',
    ])
    await expect
      .element(
        page.getByText(
          '3 other fields match your squad. Fields the file leaves empty are never cleared.',
        ),
      )
      .toBeVisible()
  })

  it('puts a value back with Keep, so it drops out of the diff, and Undo brings it back', async () => {
    await renderReview()

    await page.getByRole('button', { name: 'Keep 3 FT' }).click()
    await page.getByRole('button', { name: 'Keep 24' }).click()

    expect(activeOption().textContent).toContain('unchanged')
    expect(changeRows().slice(1)).toEqual([
      'Current ability Keeping 3 FT · Undo',
      'Age Keeping 24 · Undo',
    ])

    await page.getByRole('button', { name: 'Undo keeping Age' }).click()

    expect(activeOption().textContent).toContain('update · 1')
    expect(changeRows().slice(1)).toEqual([
      'Current ability Keeping 3 FT · Undo',
      'Age 24 25 Keep 24',
    ])
  })

  it('drops Keeping once the kept field is corrected to something else', async () => {
    await renderReview()

    await page.getByRole('button', { name: 'Keep 24' }).click()
    await correctThisRow()
    await page.getByRole('spinbutton', { name: 'Age' }).fill('30')

    expect(changeRows().slice(1)).toEqual([
      'Current ability 3 FT 2.5 FT ↓ lower than now Keep 3 FT',
      'Age 24 30 Keep 24',
    ])
  })

  it('marks a scale flip as not comparable', async () => {
    const save = loaded(squad())
    const file = {
      name: 'f.json',
      rows: fileRows(raw('Alan Able', { current_ability_scale: 'youth' })),
    }
    await render(ImportReview, { file, save, oncommitted: vi.fn(), onstartagain: vi.fn() })

    await expect.element(page.getByText('different scale — not comparable')).toBeVisible()
    expect(document.body.textContent).not.toContain('lower than now')
  })

  it('says an add is a new player', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{ArrowDown}{ArrowDown}')

    await expect
      .element(page.getByText('Imports as: a new player (no one in your squad has this name)'))
      .toBeVisible()
    await expect.element(page.getByText('Arrives with')).toBeVisible()
    const arrives = [...document.querySelectorAll('.arrives dt')].map(
      (dt) => `${dt.textContent}: ${dt.nextElementSibling!.textContent!.trim()}`,
    )
    expect(arrives).toEqual([
      'Current ability: 3 FT',
      'Potential: 3–4',
      'Starting XI slot: Not in the starting eleven',
    ])
  })

  it('says why an ambiguous row is, and how to leave it out', async () => {
    const save = loaded(squad())
    const file = { name: 'f.csv', rows: fileRows(raw('Twin')) }
    await render(ImportReview, { file, save, oncommitted: vi.fn(), onstartagain: vi.fn() })

    await expect
      .element(
        page.getByText(
          'Two players in your squad are called Twin, so the import can’t guess, and nothing imports until you pick one, add a new player, or untick the row.',
        ),
      )
      .toBeVisible()
  })

  it('names two rows on one player as such', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{ArrowDown}')

    await expect
      .element(page.getByText(/Another row in this file matches the same player/))
      .toBeVisible()
  })

  it('says a rejected row won’t be imported, with the problem under its field', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{End}')

    await expect.element(page.getByText(/^Won’t be imported until fixed/)).toBeVisible()
    await expect
      .element(page.getByRole('spinbutton', { name: 'Age' }))
      .toHaveAccessibleDescription(/./)
    expect(document.querySelectorAll('.why li')).toHaveLength(0)
  })
})

/** Render a review of `rows` over the fixture squad. */
async function renderRows(...rows: Record<string, unknown>[]) {
  const save = loaded(squad())
  await render(ImportReview, {
    file: { name: 'f.csv', rows: fileRows(...rows) },
    save,
    oncommitted: vi.fn(),
    onstartagain: vi.fn(),
  })
  list().element().focus()
}

const importsAsText = () =>
  [...document.querySelectorAll('section p')]
    .map((p) => p.textContent!.replace(/\s+/g, ' ').trim())
    .find((t) => t.startsWith('Imports as:'))

describe('resolving an exception in the comparison', () => {
  it('sets a shared name against the squad, with no select until one is chosen', async () => {
    await renderRows(raw('Twin', { age: 30 }))

    await expect
      .element(page.getByRole('table', { name: /One row in your file, 2 players in your squad/ }))
      .toBeVisible()
    expect(importsAsText()).toBe('Imports as: undecided')
    await expect.element(page.getByText('Bold values match the row from the file.')).toBeVisible()
    await expect
      .element(page.getByRole('button', { name: 'Neither: add as a new player' }))
      .toBeVisible()
    expect(document.querySelector('[role="combobox"][aria-label="Imports as"]')).toBeNull()
    expect(page.getByRole('button', { name: /^Change who/ }).elements()).toHaveLength(0)

    await page.getByRole('button', { name: 'This one' }).first().click()

    expect(importsAsText()).toBe('Imports as: Twin (your choice)')
    expect(activeOption().textContent).toContain('update · 1')
    await expect.element(importButton()).toBeEnabled()
  })

  it('keeps one of two rows on one player with Use this row', async () => {
    await renderRows(raw('Solo Guy'), raw('solo guy', { age: 30 }))

    await expect
      .element(page.getByRole('table', { name: /2 rows in your file, 1 player in your squad/ }))
      .toBeVisible()
    await page.getByRole('button', { name: 'Use this row' }).nth(1).click()

    expect(document.getElementById('import-row-0')!.textContent).toContain('not imported')
    // The name's case and the age both change.
    expect(document.getElementById('import-row-1')!.textContent).toContain('update · 2')
  })

  it('answers a possible match as the same player or a different one', async () => {
    await renderRows(raw('Alan Abel', { age: 24 }))

    expect(activeOption().textContent).toContain('! check match')
    await expect
      .element(page.getByRole('table', { name: /the name is close to someone in your squad/ }))
      .toBeVisible()
    await expect
      .element(
        page.getByText(
          'Nobody in your squad is called Alan Abel, but Alan Able is close. Until you answer, this row adds a new player.',
        ),
      )
      .toBeVisible()

    await page.getByRole('button', { name: 'Same player' }).click()
    expect(importsAsText()).toBe('Imports as: Alan Able (your choice)')

    await page.getByRole('button', { name: 'Change who Alan Abel imports as' }).click()
    await page.getByRole('option', { name: /^Match by name/ }).click()
    await page.getByRole('button', { name: 'No, add as a new player' }).click()
    expect(importsAsText()).toBe('Imports as: a new player (your choice)')
    expect(activeOption().textContent).not.toContain('!')
  })
})

describe('changing a resolved row’s target', () => {
  it('opens the one select, focused and open, and collapses back to Change on a pick', async () => {
    await renderRows(raw('Alan Able'))
    await expect
      .element(page.getByRole('button', { name: 'Change who Alan Able imports as' }))
      .toHaveTextContent('Change…')

    await page.getByRole('button', { name: 'Change who Alan Able imports as' }).click()

    const select = page.getByRole('combobox', { name: 'Imports as' })
    await expect.element(select).toHaveFocus()
    await expect.element(page.getByText('Esc keeps Alan Able.')).toBeVisible()
    await expect.element(select).toHaveAttribute('aria-expanded', 'true')
    const options = [
      ...document.querySelectorAll(
        `#${select.element().getAttribute('aria-controls')} [role="option"]`,
      ),
    ].map((o) => o.textContent!.replace(/\s+/g, ' ').trim())
    expect(options[0]).toMatch(/^Match by name/)
    expect(options.at(-1)).toMatch(/^Add as a new player/)
    expect(options).toHaveLength(6)

    await page.getByRole('option', { name: /^Add as a new player/ }).click()

    expect(importsAsText()).toBe('Imports as: a new player (your choice)')
    await expect
      .element(page.getByRole('button', { name: 'Change who Alan Able imports as' }))
      .toHaveFocus()
  })

  it('collapses when focus leaves the select, after typing to filter it', async () => {
    await renderRows(raw('Alan Able'))
    await page.getByRole('button', { name: 'Change who Alan Able imports as' }).click()

    await userEvent.keyboard('Twi{Escape}')
    await userEvent.tab()

    expect(importsAsText()).toBe('Imports as: Alan Able (matched by name)')
  })

  it('commits the highlighted player on Tab, as the one select does', async () => {
    await renderRows(raw('Alan Able'))
    await page.getByRole('button', { name: 'Change who Alan Able imports as' }).click()

    await userEvent.keyboard('Twi')
    await userEvent.tab()

    expect(importsAsText()).toBe('Imports as: Twin (your choice)')
  })

  it('collapses on Esc without leaving the detail pane', async () => {
    await renderRows(raw('Alan Able'))
    await page.getByRole('button', { name: 'Change who Alan Able imports as' }).click()

    await userEvent.keyboard('{Escape}{Escape}')

    expect(importsAsText()).toBe('Imports as: Alan Able (matched by name)')
    await expect
      .element(page.getByRole('button', { name: 'Change who Alan Able imports as' }))
      .toHaveFocus()
  })
})

describe('fixing a row in the detail pane', () => {
  it('re-validates on each change, so a fixed row leaves won’t import', async () => {
    await renderRows(raw('Broken', { age: -3 }))
    const age = page.getByRole('spinbutton', { name: 'Age' })
    await expect.element(age).toHaveAttribute('aria-invalid', 'true')

    await age.fill('21')

    expect(activeOption().textContent).toContain('add')
    expect(activeOption().textContent).not.toContain('won’t import')
    await expect.element(age).not.toHaveAttribute('aria-invalid')
    expect(importsAsText()).toBe('Imports as: a new player (no one in your squad has this name)')
  })

  it('edits an accepted row too, which re-matches its diff', async () => {
    await renderRows(raw('Alan Able', { age: 24 }))
    expect(activeOption().textContent).toContain('unchanged')

    await correctThisRow()
    await page.getByRole('spinbutton', { name: 'Age' }).fill('26')

    expect(activeOption().textContent).toContain('update · 1')
  })

  it('offers the create form’s fields, with positions on the full grid and no name', async () => {
    await renderRows(raw('Alan Able'))
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).not.toBeInTheDocument()

    await correctThisRow()

    await expect
      .element(
        page.getByText(
          'What you set here replaces the file’s value in the import. Your squad still changes only when you press Import.',
        ),
      )
      .toBeVisible()
    await expect.element(page.getByRole('combobox', { name: 'Nationality' })).toBeVisible()
    await expect.element(page.getByRole('slider', { name: 'Current ability' })).toBeVisible()
    await expect.element(page.getByRole('switch', { name: 'Youth scale' })).toBeVisible()
    await expect.element(page.getByRole('combobox', { name: 'Starting XI slot' })).toBeVisible()
    await expect.element(page.getByRole('gridcell', { name: /^DCR,/ })).toBeVisible()
    expect(page.getByRole('textbox', { name: 'Name' }).elements()).toHaveLength(0)
  })

  it('lists a problem the pane has no field for above the fields', async () => {
    await renderRows(raw('Broken', { contract_type: 'forever' }))

    expect(document.querySelectorAll('.why li')).toHaveLength(1)
  })

  it('puts a bad Starting XI slot under its field', async () => {
    await renderRows(raw('Alan Able', { selected_slot: 'FOO' }))

    await expect
      .element(page.getByRole('combobox', { name: 'Starting XI slot' }))
      .toHaveAccessibleDescription(/not a position the game defines/)
  })
})

describe('the CA/PA statement', () => {
  it('shows once at the top, and dismissing it lasts for this review', async () => {
    await renderReview()
    const note = page.getByRole('note')
    await shows('note', 'stars in any file are an estimate')
    expect(document.querySelectorAll('[role="note"]')).toHaveLength(1)

    await page.getByRole('button', { name: 'Dismiss the note about ability' }).click()

    await expect.element(note).not.toBeInTheDocument()
  })
})

describe('committing', () => {
  /** Untick both rows on Solo Guy so nothing ambiguous is left. */
  async function unblock() {
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }{ArrowDown}{ArrowDown}{ }')
  }

  it('is blocked while an included row is ambiguous, saying so', async () => {
    await renderReview()

    await expect
      .element(
        page.getByText('2 ambiguous rows to resolve before you can import: Solo Guy, solo guy.'),
      )
      .toBeVisible()
    await expect.element(importButton()).toBeDisabled()
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }')
    await expect.element(importButton()).toBeEnabled()
  })

  it('counts one ambiguous row as one', async () => {
    const save = loaded(squad())
    await render(ImportReview, {
      file: { name: 'f.csv', rows: fileRows(raw('Twin')) },
      save,
      oncommitted: vi.fn(),
      onstartagain: vi.fn(),
    })

    await expect
      .element(page.getByText('1 ambiguous row to resolve before you can import: Twin.'))
      .toBeVisible()
  })

  it('is blocked when nothing would be written', async () => {
    const save = loaded(squad())
    await render(ImportReview, {
      file: { name: 'f.csv', rows: fileRows(raw('Alan Able', { age: 24 })) },
      save,
      oncommitted: vi.fn(),
      onstartagain: vi.fn(),
    })

    await expect
      .element(page.getByText('0 updated, 0 added, 1 unchanged, 0 not imported.'))
      .toBeVisible()
    await expect.element(importButton()).toBeDisabled()
  })

  it('sends one batch, waits locked, and hands over the result notice', async () => {
    const { save, importBatch, oncommitted } = await renderReview()
    let answer!: (outcome: ImportOutcome) => void
    importBatch.mockReset().mockReturnValue(new Promise((resolve) => (answer = resolve)))
    await unblock()
    await expect
      .element(
        page.getByText(
          '1 updated, 1 added, 0 unchanged, 3 not imported: Solo Guy, solo guy, Broken.',
        ),
      )
      .toBeVisible()

    await importButton().click()

    await expect.element(importButton()).toHaveTextContent('Importing…')
    expect(list().element().closest('[inert]')).not.toBeNull()
    const [batch] = importBatch.mock.calls[0]!
    expect(batch.writes.map((w) => w.op)).toEqual(['update', 'create'])
    answer({ outcome: 'applied' })
    await vi.waitFor(() =>
      expect(oncommitted).toHaveBeenCalledWith(
        '1 updated, 1 added, 0 unchanged, 3 not imported: Solo Guy, solo guy, Broken',
      ),
    )
    expect(save.importBatch).toHaveBeenCalledOnce()
  })

  it.each([
    ['unavailable', 'Couldn’t reach your save'],
    ['rate_limited', 'reached a limit'],
  ] as const)('retries the same batch after %s', async (outcome, message) => {
    const { importBatch, oncommitted } = await renderReview([{ outcome }, { outcome: 'applied' }])
    await unblock()

    await importButton().click()
    await shows('alert', message)
    // The batch waits as built, so the decisions behind it are locked.
    expect(list().element().closest('[inert]')).not.toBeNull()
    await importButton().click()

    await vi.waitFor(() => expect(oncommitted).toHaveBeenCalledOnce())
    expect(importBatch.mock.calls[1]![0]).toBe(importBatch.mock.calls[0]![0])
  })

  it('words the account’s refusal by its reason', async () => {
    const { save } = await renderReview([
      {
        outcome: 'rate_limited',
        refusal: { title: 'You’ve made too many changes today', text: 'Try again in 5 hours.' },
      },
      { outcome: 'full' },
    ])
    save.mode = 'account'
    await unblock()

    await importButton().click()
    await shows(
      'alert',
      'You’ve made too many changes today, so nothing was imported. Try again in 5 hours.',
    )
    await importButton().click()
    await shows('alert', 'would take your account past 10 MiB')
  })

  it.each([
    ['the import', 'unauthenticated'],
    ['an earlier change', 'unavailable'],
  ] as const)('offers no retry when %s finds the session has ended', async (_, outcome) => {
    session.expired = true
    onTestFinished(() => void (session.expired = false))
    await renderReview([{ outcome }])
    await unblock()

    await importButton().click()

    await shows('alert', 'Your session has ended, so nothing was imported.')
    await expect.element(importButton()).toHaveTextContent('Import')
    expect(page.getByRole('button', { name: 'Back to the review' }).query()).toBeNull()
  })

  it('drops the failed batch on Back to the review, building a new one next time', async () => {
    const { importBatch } = await renderReview([{ outcome: 'unavailable' }, { outcome: 'applied' }])
    await unblock()

    await importButton().click()
    await shows('alert', 'Your review is still here')
    await page.getByRole('button', { name: 'Back to the review' }).click()

    expect(list().element().closest('[inert]')).toBeNull()
    expect(document.querySelector('[role="alert"]')).toBeNull()
    await expect.element(importButton()).toHaveTextContent('Import')
    await importButton().click()
    await vi.waitFor(() => expect(importBatch).toHaveBeenCalledTimes(2))
    expect(importBatch.mock.calls[1]![0]).not.toBe(importBatch.mock.calls[0]![0])
  })

  it('builds a fresh batch after a conflict, the review recomputed', async () => {
    const { importBatch } = await renderReview([
      { outcome: 'conflict', rows: [] },
      { outcome: 'full' },
    ])
    await unblock()

    await importButton().click()
    await shows('alert', 'changed elsewhere')
    await expect.element(importButton()).toHaveTextContent('Import')
    await importButton().click()
    await shows('alert', 'no room left')

    expect(importBatch.mock.calls[1]![0]).not.toBe(importBatch.mock.calls[0]![0])
  })

  it('stays on the review when the store refuses it, logging the bug', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await renderReview([{ outcome: 'invalid', rejections: [] }])
    await unblock()

    await importButton().click()

    await shows('alert', 'This is a bug')
    expect(error).toHaveBeenCalledWith('import batch refused', [])
    error.mockRestore()
  })
})

describe('a conflict’s reload', () => {
  /** The save as another device leaves it: `change` applied to the storedSave document. */
  function elsewhere(
    save: ActiveSave,
    change: (document: SaveBundle) => SaveBundle,
    rows: (document: SaveBundle) => ConflictRow[] = () => [],
  ) {
    return async (): Promise<ImportOutcome> => {
      const document = save.current!.document
      save.current = {
        revision: 1,
        document: change(JSON.parse(JSON.stringify(document)) as SaveBundle),
      }
      return { outcome: 'conflict', rows: rows(document) }
    }
  }
  const named = (document: SaveBundle, name: string) =>
    document.players.find((p) => p.name === name)!

  /** Alan Able's age set to 25, Solo Guy deleted and New Boy added, elsewhere. */
  async function reloadAfterConflict() {
    const rendered = await renderReview()
    const { save, importBatch } = rendered
    importBatch.mockReset().mockImplementationOnce(
      elsewhere(
        save,
        (document) => {
          const solo = named(document, 'Solo Guy')
          const newBoy = { ...named(document, 'Alan Able'), id: id(), name: 'New Boy', age: 24 }
          return {
            ...document,
            players: [
              ...document.players
                .filter((p) => p !== solo && p.id !== solo.id)
                .map((p) => (p.name === 'Alan Able' ? { ...p, age: 25, version: 2 } : p)),
              newBoy,
            ],
            player_positions: [
              ...document.player_positions.filter((p) => p.player_id !== solo.id),
              { player_id: newBoy.id, slot_code: 'DC' },
            ],
          }
        },
        (document) => [
          {
            reason: 'stale',
            entity: 'player',
            id: named(document, 'Alan Able').id,
            current: { ...named(document, 'Alan Able'), age: 25, version: 2 },
          },
          { reason: 'gone', entity: 'player', id: named(document, 'Solo Guy').id },
        ],
      ),
    )
    // Untick Solo Guy, leaving solo guy to update them.
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }')
    await importButton().click()
    await shows('alert', 'elsewhere')
    return rendered
  }

  const banner = () => page.getByTestId('reload-banner')
  const reloadBox = () => page.getByRole('group', { name: 'Changed by the reload' })
  const reloadBoxText = () => reloadBox().element().textContent!.replace(/\s+/g, ' ').trim()

  it('stays on the review, recomputed with the decisions kept, the banner naming what changed', async () => {
    const { oncommitted } = await reloadAfterConflict()

    await expect
      .element(banner())
      .toHaveTextContent(
        'Alan Able was edited and Solo Guy was deleted elsewhere. The review now reads against the save as it is: 3 rows changed by the reload to check.',
      )
    expect(optionTexts()).toEqual([
      '☑ ↻ Alan Able ! check',
      // The untick survives the reload.
      '☐ Solo Guy not imported',
      '☑ ↻ New Boy ! check',
      '☑ ↻ solo guy ! check',
      '☑ Broken ! won’t import',
    ])
    expect(oncommitted).not.toHaveBeenCalled()
  })

  it('opens the first changed row with what it did before and does now', async () => {
    await reloadAfterConflict()

    expect(activeName()).toContain('Alan Able')
    expect(reloadBoxText()).toBe(
      '↻ The reload changed this row Before: updates Alan Able: Current ability 3 FT → 2.5 FT, Age 24 → 25 Now: updates Alan Able: Current ability 3 FT → 2.5 FT Mark as checked',
    )
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(reloadBoxText()).toContain('Before: adds a new player Now: matches New Boy, no changes')
  })

  it('blocks Import until every changed row is checked, the banner counting down', async () => {
    await reloadAfterConflict()

    await expect
      .element(
        page.getByText(
          '3 rows changed by the reload to check before you can import: Alan Able, New Boy, solo guy.',
        ),
      )
      .toBeVisible()
    await expect.element(importButton()).toBeDisabled()

    await page.getByRole('button', { name: 'Mark as checked' }).click()
    expect(optionTexts()[0]).toBe('☑ Alan Able update · 1')
    await expect.element(banner()).toMatchTextContent('2 rows changed by the reload to check.')

    list().element().focus()
    await userEvent.keyboard('!')
    expect(activeName()).toContain('New Boy')
    await page.getByRole('button', { name: 'Mark as checked' }).click()
    await expect.element(banner()).toMatchTextContent('1 row changed by the reload to check.')
    list().element().focus()
    await userEvent.keyboard('!')
    expect(activeName()).toContain('solo guy')
    await page.getByRole('button', { name: 'Mark as checked' }).click()

    await expect
      .element(banner())
      .toMatchTextContent('Every changed row has been checked. Import again when ready.')
    expect(reloadBox().elements()).toHaveLength(0)
    await expect.element(importButton()).toBeEnabled()
  })

  it('checks a changed row when it is unticked or given a target', async () => {
    await reloadAfterConflict()

    list().element().focus()
    await userEvent.keyboard('{ }')
    expect(optionTexts()[0]).toBe('☐ Alan Able not imported')

    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await page.getByRole('button', { name: 'Change who New Boy imports as' }).click()
    await page.getByRole('option', { name: /^Add as a new player/ }).click()
    expect(optionTexts()[2]).toBe('☑ New Boy add')
    await expect.element(banner()).toMatchTextContent('1 row changed by the reload to check.')
  })

  it('says a changed row left ambiguous still needs a decision, checked once resolved', async () => {
    const save = loaded(squad())
    const importBatch = vi.spyOn(save, 'importBatch')
    await render(ImportReview, {
      file: { name: 'f.csv', rows: fileRows(raw('Twin', { age: 30 })) },
      save,
      oncommitted: vi.fn(),
      onstartagain: vi.fn(),
    })
    await page.getByRole('button', { name: 'This one' }).first().click()
    // Elsewhere, the chosen Twin is deleted.
    const chosen = save.current!.document.players.filter((p) => p.name === 'Twin')[0]!
    importBatch.mockImplementationOnce(
      elsewhere(save, (document) => ({
        ...document,
        players: document.players.filter((p) => p.id !== chosen.id),
        player_positions: document.player_positions.filter((p) => p.player_id !== chosen.id),
      })),
    )
    await importButton().click()
    await shows('alert', 'elsewhere')

    await expect.element(reloadBox()).toMatchTextContent('Still needs a decision')
    expect(page.getByRole('button', { name: 'Mark as checked' }).elements()).toHaveLength(0)
    expect(activeOption().textContent).toContain('! check')
    // Counted once, as ambiguous.
    await expect
      .element(page.getByText('1 ambiguous row to resolve before you can import: Twin.'))
      .toBeVisible()

    await page.getByRole('button', { name: 'This one' }).first().click()

    expect(reloadBox().elements()).toHaveLength(0)
    await expect.element(banner()).toMatchTextContent('Every changed row has been checked.')
    await expect.element(importButton()).toBeEnabled()
  })

  it('brings back a changed row’s mark when a bulk answer to it is undone', async () => {
    const save = loaded(squad())
    const importBatch = vi.spyOn(save, 'importBatch')
    await render(ImportReview, {
      file: { name: 'f.csv', rows: fileRows(raw('Broken', { age: -3 }), raw('Alan Abel')) },
      save,
      oncommitted: vi.fn(),
      onstartagain: vi.fn(),
    })
    await choose('Leave out every row that won’t import')
    // Elsewhere, the near miss is renamed to another one.
    importBatch.mockImplementationOnce(
      elsewhere(save, (document) => ({
        ...document,
        players: document.players.map((p) =>
          p.name === 'Alan Able' ? { ...p, name: 'Alan Abell', version: 2 } : p,
        ),
      })),
    )
    await importButton().click()
    await shows('alert', 'elsewhere')
    // The earlier action can't be undone across the reload.
    expect(page.getByRole('button', { name: 'Undo' }).elements()).toHaveLength(0)
    expect(optionTexts()[1]).toBe('☑ ↻ Alan Abel ! check')

    await choose('Add every possible match as new')
    expect(optionTexts()[1]).toBe('☑ Alan Abel add')
    await expect.element(importButton()).toBeEnabled()
    await page.getByRole('button', { name: 'Undo' }).click()

    expect(optionTexts()[1]).toBe('☑ ↻ Alan Abel ! check')
    await expect.element(importButton()).toBeDisabled()
  })

  it('puts the rejections of a batch the save refused on their rows', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { importBatch } = await renderReview()
    importBatch.mockReset().mockImplementationOnce(async (batch) => ({
      outcome: 'invalid',
      rejections: [
        {
          entity: 'player',
          id: (batch.writes[1] as { row: { id: string } }).row.id,
          label: 'New Boy',
          index: 1,
          rule: 'shape',
          path: ['age'],
          message: 'Age is out of range.',
        },
      ],
    }))
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }{ArrowDown}{ArrowDown}{ }')
    await importButton().click()
    await shows('alert', 'This is a bug')

    list().element().focus()
    await userEvent.keyboard('{Home}{ArrowDown}{ArrowDown}')
    expect(activeName()).toBe('New Boy')
    await expect.element(page.getByText('The save refused this row:')).toBeVisible()
    await expect.element(page.getByText('Age is out of range.')).toBeVisible()
    error.mockRestore()
  })
})

describe('the starting eleven (ADR 0014 §7)', () => {
  const ELEVEN = ['GK', 'DL', 'DCL', 'DCR', 'DR', 'DML', 'DMR', 'AML', 'AMC', 'AMR', 'ST']
  const elevenRaws = () =>
    ELEVEN.map((slot) => raw(`P ${slot}`, { positions: [slot], selected_slot: slot }))

  async function renderXi(raws: unknown[], bundle: SaveBundle = squad()) {
    const save = loaded(bundle)
    const importBatch = vi.spyOn(save, 'importBatch').mockResolvedValue({ outcome: 'applied' })
    const oncommitted = vi.fn()
    await render(ImportReview, {
      file: { name: 'xi.json', rows: fileRows(...raws) },
      save,
      oncommitted,
      onstartagain: vi.fn(),
    })
    // The bar folds the details away until it is opened.
    await xiBar().click()
    return { importBatch, oncommitted }
  }

  const xiBar = () => page.getByRole('button', { name: /^Starting XI/ })
  /** What the opened bar shows. */
  const xiSection = () => ({
    element: () => document.querySelector('.xi [data-slot="accordion-content"]')!,
  })
  /** The element `locator` finds comes to read like `text`. */
  const textOf = (locator: { element: () => Element }, text: RegExp) =>
    vi.waitFor(() => expect(locator.element().textContent).toMatch(text))

  it('proposes a new formation, lists the placements, and places them in the one batch', async () => {
    const { importBatch, oncommitted } = await renderXi(elevenRaws())

    await expect
      .element(xiBar())
      .toHaveTextContent(
        'Starting XI: no formation has these eleven slots, so the import adds 4-2-3-1',
      )
    await textOf(xiSection(), /the import adds one/)
    await expect.element(page.getByLabelText('Formation name')).toHaveValue('4-2-3-1')
    await textOf(xiSection(), /It becomes your active formation\./)
    const lines = page.getByRole('list', { name: 'What placing the eleven will do' })
    await textOf(lines, /P DCR → DCR #1/)

    await page.getByLabelText('Formation name').fill('Mine')
    await importButton().click()

    await vi.waitFor(() => expect(oncommitted).toHaveBeenCalled())
    const [batch] = importBatch.mock.calls[0]!
    expect(batch.writes.map((w) => `${w.op} ${w.entity}`)).toEqual([
      ...ELEVEN.map(() => 'create player'),
      'create formation',
      ...ELEVEN.map(() => 'create formation_position'),
      'update club',
      ...ELEVEN.map(() => 'create depth_slot'),
    ])
    expect(oncommitted.mock.calls[0]![0]).toBe(
      '0 updated, 11 added, 0 unchanged, 0 not imported. Starting XI placed at rank 1 in a new formation, Mine, now active.',
    )
  })

  /** The squad with an active formation, `name`, on `slots`. */
  function withFormation(name: string, slots: readonly string[]): SaveBundle {
    const save = squad()
    const edited = applyEdits(save, addFormation(save, save.clubs[0]!, name, slots as SlotCode[]))
    edited.clubs[0] = { ...edited.clubs[0]!, active_formation_id: edited.formations[0]!.id }
    return storedSave(edited)
  }

  it('places the eleven in the existing formation with their slots', async () => {
    const { importBatch } = await renderXi(elevenRaws(), withFormation('Plan A', ELEVEN))
    await expect
      .element(xiBar())
      .toHaveTextContent('Starting XI: 11 players go into Plan A, your active formation')

    await textOf(
      xiSection(),
      /Into Plan A, your active formation, the formation with these eleven slots\./,
    )
    await importButton().click()
    await vi.waitFor(() => expect(importBatch).toHaveBeenCalled())
    const [batch] = importBatch.mock.calls[0]!
    expect(batch.writes.filter((w) => w.entity === 'formation')).toEqual([])
  })

  it('names an existing formation that isn’t the active one plainly', async () => {
    const save = withFormation('Plan A', ELEVEN)
    save.clubs[0] = { ...save.clubs[0]!, active_formation_id: null }
    await renderXi(elevenRaws(), save)

    await textOf(xiSection(), /Into Plan A, the formation with these eleven slots\./)
  })

  it('says who arrives outside the eleven', async () => {
    await renderXi([...elevenRaws(), raw('Spare Man')])

    await textOf(
      xiSection(),
      /The other 1 arrives unplaced\. Nobody already in the formation is removed; they move down their slot’s depth\./,
    )
  })

  it('makes a new formation active only when the checkbox is ticked', async () => {
    const FOUR_4_2 = ['GK', 'DL', 'DCL', 'DCR', 'DR', 'ML', 'MCL', 'MCR', 'MR', 'STL', 'STR']
    const { importBatch, oncommitted } = await renderXi(
      elevenRaws(),
      withFormation('Plan A', FOUR_4_2),
    )

    await textOf(xiSection(), /the import adds one/)
    await page.getByLabelText('Make this the active formation').click()
    await importButton().click()

    await vi.waitFor(() => expect(oncommitted).toHaveBeenCalled())
    const [batch] = importBatch.mock.calls[0]!
    expect(batch.writes.filter((w) => w.entity === 'club')).toHaveLength(1)
    expect(oncommitted.mock.calls[0]![0]).toMatch(/in a new formation, 4-2-3-1, now active\.$/)
  })

  it('warns when the eleven are incomplete, and still lets the file import', async () => {
    const { oncommitted } = await renderXi(elevenRaws().slice(1))

    await textOf(xiSection(), /Starting XI incomplete: no formation placed\./)
    await expect.element(importButton()).toBeEnabled()
    await importButton().click()
    await vi.waitFor(() =>
      expect(oncommitted).toHaveBeenCalledWith('0 updated, 10 added, 0 unchanged, 0 not imported'),
    )
  })

  it('notes a pick out of position in the detail pane without rejecting the row', async () => {
    await renderXi([raw('Odd One', { positions: ['DC'], selected_slot: 'ST' })])

    await expect
      .element(page.getByTestId('out-of-position'))
      .toHaveTextContent(
        'Out of position: ST isn’t one of this player’s positions. FM allows it, so the pick stands.',
      )
    await expect.element(page.getByText('add', { exact: true })).toBeVisible()
  })
})

describe('the footer', () => {
  const summary = () => page.getByTestId('review-summary')

  it('counts blockers and optional reviews, and resolves the first blocker', async () => {
    await renderReview()

    await expect
      .element(summary())
      .toMatchTextContent(
        /^2 blockers · 1 optional review\s*2 ambiguous rows to resolve before you can import: Solo Guy, solo guy\.$/,
      )
    // On a tab that shows it, Resolve stays on the tab.
    await page.getByRole('button', { name: /^Resolve Solo Guy/ }).click()
    expect(activeName()).toBe('Solo Guy')
    expect(page.getByRole('tab', { name: /^All/ }).element().getAttribute('aria-selected')).toBe(
      'true',
    )
    await page.getByRole('tab', { name: /Adds/ }).click()
    await page.getByRole('button', { name: /^Resolve Solo Guy/ }).click()

    expect(activeName()).toBe('Solo Guy')
    expect(
      page
        .getByRole('tab', { name: /Needs you/ })
        .element()
        .getAttribute('aria-selected'),
    ).toBe('true')
    expect(detailHas(document.activeElement)).toBe(true)
  })

  it('has nothing to resolve once nothing blocks', async () => {
    await renderReview()
    list().element().focus()
    // Untick both rows that claim Solo Guy.
    await userEvent.keyboard('{ArrowDown}{ }{ArrowDown}{ArrowDown}{ }')

    await expect.element(summary()).toMatchTextContent(/^1 optional review\s*1 updated, 1 added,/)
    expect(page.getByRole('button', { name: /^Resolve (?!all…)/ }).elements()).toHaveLength(0)
  })
})

describe('Resolve all…', () => {
  /** The fixture's five rows, and a near miss for Alan Able. */
  const review = () =>
    renderRows(
      raw('Solo Guy'),
      raw('Twin'),
      raw('solo guy'),
      raw('Broken', { age: -3 }),
      raw('Alan Abel', { age: 24 }),
    )
  const undo = () => page.getByRole('button', { name: 'Undo' })

  it('offers five actions on every tab, each with its count, 0 disabled', async () => {
    await review()
    const items = () =>
      page
        .getByRole('menuitem')
        .elements()
        .map((e) => [e.textContent!.replace(/\s+/g, ' ').trim(), e.ariaDisabled])

    await trigger().click()
    await expect.element(page.getByRole('menu')).toMatchTextContent('Needs you · 5')
    await expect
      .element(page.getByRole('menu'))
      .toMatchTextContent('Rows you’ve already answered stay as they are.')
    expect(items().map(([text]) => text)).toEqual([
      'Add every ambiguous row as a new player 3',
      'Leave out every ambiguous row 3',
      'Use every possible match 1',
      'Add every possible match as new 1',
      'Leave out every row that won’t import 1',
    ])
    await menuItem('Leave out every ambiguous row').click()

    await page.getByRole('tab', { name: /Unchanged/ }).click()
    await trigger().click()
    expect(items().map(([, disabled]) => disabled)).toEqual([
      'true',
      'true',
      expect.not.stringMatching('true'),
      expect.not.stringMatching('true'),
      expect.not.stringMatching('true'),
    ])
  })

  it('answers the rows, updating the tabs, badges, footer and Import, and names them', async () => {
    await review()
    await page.getByRole('tab', { name: /Needs you/ }).click()
    await expect.element(importButton()).toBeDisabled()

    await choose('Add every ambiguous row as a new player')

    await expect
      .element(page.getByText('Added 3 ambiguous rows as new players: Solo Guy, Twin, solo guy.'))
      .toBeVisible()
    expect(tabNames()).toEqual([
      'All · 5',
      '! Needs you · 2',
      'Updates · 0',
      'Adds · 4',
      'Unchanged · 0',
      'Not imported · 1',
    ])
    // All still on Needs you, until the tab changes.
    expect(optionTexts()).toEqual([
      '☑ Solo Guy add',
      '☑ Twin add',
      '☑ solo guy add',
      '☑ Broken ! won’t import',
      '☑ Alan Abel ! check match',
    ])
    await expect
      .element(page.getByTestId('review-summary'))
      .toMatchTextContent('2 optional reviews')
    await expect.element(importButton()).toBeEnabled()

    // A second action leaves the first one's rows where they are.
    await choose('Leave out every row that won’t import')
    expect(optionTexts()).toHaveLength(5)
    expect(optionTexts()[3]).toBe('☐ Broken not imported')
    await page.getByRole('tab', { name: /^All/ }).click()
    await page.getByRole('tab', { name: /Needs you/ }).click()
    expect(optionTexts()).toEqual(['☑ Alan Abel ! check match'])
  })

  it('leaves the tabs scrolling on a phone, the page no wider than the screen', async () => {
    const { innerWidth, innerHeight } = window
    onTestFinished(() => page.viewport(innerWidth, innerHeight))
    await page.viewport(390, 800)
    await review()

    await expect.element(trigger()).toBeInViewport()
    expect(document.documentElement.scrollWidth).toBe(390)
  })

  it('fits its menu on the narrowest phone, counts and all', async () => {
    const { innerWidth, innerHeight } = window
    onTestFinished(() => page.viewport(innerWidth, innerHeight))
    await page.viewport(320, 800)
    await review()

    await trigger().click()

    const menu = page.getByRole('menu').element().getBoundingClientRect()
    expect(menu.left).toBeGreaterThanOrEqual(0)
    expect(menu.right).toBeLessThanOrEqual(320)
  })

  it('adds no row to a tab it wasn’t on', async () => {
    await review()
    await page.getByRole('tab', { name: /Updates/ }).click()

    await choose('Leave out every ambiguous row')

    expect(optionTexts()).toEqual([])
  })

  it('undoes only what it did, keeping rows answered before and values changed since', async () => {
    await review()
    // Twin is answered by hand first, and Solo Guy's age corrected after.
    await userEvent.keyboard('{ArrowDown}')
    await page.getByRole('button', { name: 'Neither: add as a new player' }).click()
    await choose('Add every ambiguous row as a new player')
    await expect.element(page.getByText(/^Added 2 ambiguous rows/)).toBeVisible()
    list().element().focus()
    await userEvent.keyboard('{Home}')
    await correctThisRow()
    await page.getByRole('spinbutton', { name: 'Age' }).fill('31')
    await userEvent.keyboard('{Tab}')

    await undo().click()

    expect(optionTexts().slice(0, 3)).toEqual([
      '☑ Solo Guy ! ambiguous',
      '☑ Twin add',
      '☑ solo guy ! ambiguous',
    ])
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(31)
    expect(page.getByText(/^Added 2 ambiguous rows/).elements()).toHaveLength(0)
    expect(undo().elements()).toHaveLength(0)
    await expect.element(importButton()).toBeDisabled()
  })

  it('keeps an answer given by hand since, and goes once there’s nothing to undo', async () => {
    await renderRows(raw('Twin', { age: 30 }), raw('Twin', { age: 31 }))
    await choose('Add every ambiguous row as a new player')
    const chooseTwin = async () => {
      await page.getByRole('button', { name: 'Change who Twin imports as' }).click()
      await page.getByRole('option', { name: /^Twin/ }).first().click()
    }
    await chooseTwin()

    await undo().click()

    expect(optionTexts()).toEqual(['☑ Twin update · 1', '☑ Twin ! ambiguous'])

    await choose('Leave out every ambiguous row')
    await userEvent.keyboard('{Escape}')
    list().element().focus()
    await userEvent.keyboard('{End}{ }')
    expect(optionTexts()[1]).toBe('☑ Twin ! ambiguous')
    expect(undo().elements()).toHaveLength(0)
  })

  it('moves to a row the tab shows when Undo takes the active one off it', async () => {
    await review()
    await choose('Add every ambiguous row as a new player')
    await page.getByRole('tab', { name: /Adds/ }).click()
    expect(activeName()).toBe('Solo Guy')

    await undo().click()

    expect(optionTexts()).toEqual(['☑ Alan Abel ! check match'])
    expect(activeName()).toBe('Alan Abel')
  })

  it('leaves the row in the details when Undo empties the tab', async () => {
    await renderRows(raw('Twin'))
    await choose('Add every ambiguous row as a new player')
    await page.getByRole('tab', { name: /Adds/ }).click()

    await undo().click()

    expect(optionTexts()).toEqual([])
    await expect.element(page.getByRole('region', { name: 'Twin Row 1 of 1' })).toBeVisible()
  })

  it('works from the keyboard, focus going back to the button and then the list', async () => {
    await review()
    trigger().element().focus()

    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('menu')).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.element(page.getByText(/^Left out 3 ambiguous rows/)).toBeVisible()
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger().element()))

    undo().element().focus()
    await userEvent.keyboard('{Enter}')
    expect(optionTexts()[0]).toBe('☑ Solo Guy ! ambiguous')
    expect(document.activeElement).toBe(list().element())
  })

  it('counts its answers in what Start again drops', async () => {
    await review()
    await choose('Leave out every ambiguous row')

    await page.getByRole('button', { name: 'Start again…' }).click()

    await expect
      .element(page.getByRole('alertdialog'))
      .toMatchTextContent('including the 3 rows you’ve answered')
  })
})

describe('Start again', () => {
  it('asks first, saying what it drops, and only Start again drops the review', async () => {
    const { onstartagain } = await renderReview()
    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ }')

    await page.getByRole('button', { name: 'Start again…' }).click()
    const dialog = page.getByRole('alertdialog', { name: 'Start again?' })
    await expect
      .element(dialog)
      .toMatchTextContent(
        'Nothing from this file has been imported yet. Starting again drops this review, including the 1 row you’ve answered, and takes you back to pick or paste a file.',
      )
    await dialog.getByRole('button', { name: 'Keep reviewing' }).click()
    expect(onstartagain).not.toHaveBeenCalled()

    await page.getByRole('button', { name: 'Start again…' }).click()
    await page.getByRole('button', { name: 'Start again', exact: true }).click()
    expect(onstartagain).toHaveBeenCalledOnce()
  })
})
