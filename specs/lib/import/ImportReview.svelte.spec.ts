// The import review (ADR 0016 §§1, 3, 5, 9) in real Chromium: the list's
// keyboard contract, the tick, the diff and Keep, the CA/PA statement, and a
// commit that waits and locks (ADR 0014 §8).
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import { ENTITY_SCHEMAS, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import ImportReview from '#lib/import/ImportReview.svelte'
import type { ImportOutcome } from '#lib/save/active-save.svelte.ts'
import { loaded } from '../shell/testing/loaded'
import { id, newSave } from '../storage/testing/fixtures'
import { fileRows, raw } from './testing/club'

/** The fixture club with Alan Able (24, 3★ DC), Solo Guy and two Twins. */
function squad(): SaveBundle {
  const save = newSave()
  const clubId = save.clubs[0]!.id
  const player = (name: string, fields: object = {}) =>
    ENTITY_SCHEMAS.player.parse({
      id: id(),
      club_id: clubId,
      name,
      current_ability_stars: 3,
      current_ability_scale: 'first_team',
      potential_floor: 3,
      potential_ceiling: 4,
      version: 1,
      ...fields,
    })
  const players = [
    player('Alan Able', { age: 24 }),
    player('Solo Guy'),
    player('Twin'),
    player('Twin'),
  ]
  return {
    ...save,
    players,
    player_positions: players.map((p) => ({ player_id: p.id, slot_code: 'DC' })),
  }
}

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
  await render(ImportReview, { file: FILE, save, oncommitted })
  return { save, importBatch, oncommitted }
}

const list = () => page.getByRole('listbox', { name: 'Rows in the file' })
const activeOption = () =>
  document.getElementById(list().element().getAttribute('aria-activedescendant')!)!
const activeName = () => activeOption().querySelector('.name')!.textContent
/** The one element with `role` comes to hold `text`. */
const shows = (role: string, text: string) =>
  vi.waitFor(() => expect(document.querySelector(`[role="${role}"]`)?.textContent).toContain(text))
const importButton = () => page.getByRole('button', { name: /^(Import|Retry|Importing…)$/ })

describe('the list of rows', () => {
  it('shows every row in file order with a badge, ! on those that need a decision', async () => {
    await renderReview()

    const options = [...document.querySelectorAll('[role="option"]')].map((o) =>
      o.textContent!.replace(/\s+/g, ' ').trim(),
    )
    expect(options).toEqual([
      '☑ Alan Able update · 2',
      '☑ Solo Guy ! same player twice',
      '☑ New Boy add',
      '☑ solo guy ! same player twice',
      '☑ Broken ! won’t import',
    ])
    await expect
      .element(page.getByTestId('import-counts'))
      .toHaveTextContent('1 update · 0 unchanged · 1 add · 2 ambiguous · 1 won’t be imported')
  })

  it('is one Tab stop, moved with ↑ ↓ Home End, the detail pane following', async () => {
    await renderReview()
    expect(document.querySelectorAll('[tabindex="0"]')).toHaveLength(1)

    list().element().focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(activeName()).toBe('New Boy')
    await expect
      .element(page.getByRole('heading', { level: 3 }))
      .toHaveTextContent('New Boy row 3 of 5')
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

    expect(activeOption().textContent).toContain('☐')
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

  it('names an update’s target and lists only the changes, flagging a drop', async () => {
    await renderReview()

    await expect.element(page.getByText('Imports as: Alan Able (matched by name)')).toBeVisible()
    const lines = [...document.querySelectorAll('.diff li')].map((li) =>
      li.textContent!.replace(/\s+/g, ' ').trim(),
    )
    expect(lines).toEqual([
      'Current ability 3 FT → 2.5 FT ▼ lower than now Keep 3 FT',
      'Age 24 → 25 Keep 24',
    ])
  })

  it('puts a value back with Keep, so it drops out of the diff', async () => {
    await renderReview()

    await page.getByRole('button', { name: 'Keep 3 FT' }).click()
    await page.getByRole('button', { name: 'Keep 24' }).click()

    await expect
      .element(page.getByText('No changes: everything the file says matches your squad.'))
      .toBeVisible()
    expect(activeOption().textContent).toContain('unchanged')
  })

  it('marks a scale flip as not comparable', async () => {
    const save = loaded(squad())
    const file = {
      name: 'f.json',
      rows: fileRows(raw('Alan Able', { current_ability_scale: 'youth' })),
    }
    await render(ImportReview, { file, save, oncommitted: vi.fn() })

    await expect.element(page.getByText('different scale — not comparable')).toBeVisible()
    expect(document.body.textContent).not.toContain('lower than now')
  })

  it('says an add is a new player', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{ArrowDown}{ArrowDown}')

    await expect
      .element(page.getByText('Imports as: New player (no match in your squad)'))
      .toBeVisible()
  })

  it('says why an ambiguous row is, and how to leave it out', async () => {
    const save = loaded(squad())
    const file = { name: 'f.csv', rows: fileRows(raw('Twin')) }
    await render(ImportReview, { file, save, oncommitted: vi.fn() })

    await expect
      .element(
        page.getByText('Several players in your squad share this name. Untick it to leave it out.'),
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

  it('lists why a rejected row won’t be imported', async () => {
    await renderReview()
    list().element().focus()

    await userEvent.keyboard('{End}')

    await expect.element(page.getByText('Won’t be imported until fixed:')).toBeVisible()
    expect(document.querySelectorAll('.why li')).toHaveLength(1)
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
      .element(page.getByText('2 ambiguous rows to resolve before you can import.'))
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
    })

    await expect
      .element(page.getByText('1 ambiguous row to resolve before you can import.'))
      .toBeVisible()
  })

  it('is blocked when nothing would be written', async () => {
    const save = loaded(squad())
    await render(ImportReview, {
      file: { name: 'f.csv', rows: fileRows(raw('Alan Able', { age: 24 })) },
      save,
      oncommitted: vi.fn(),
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

  it('retries the same batch after unavailable', async () => {
    const { importBatch, oncommitted } = await renderReview([
      { outcome: 'unavailable' },
      { outcome: 'applied' },
    ])
    await unblock()

    await importButton().click()
    await shows('alert', 'Couldn’t reach your save')
    // The batch waits as built, so the decisions behind it are locked.
    expect(list().element().closest('[inert]')).not.toBeNull()
    await importButton().click()

    await vi.waitFor(() => expect(oncommitted).toHaveBeenCalledOnce())
    expect(importBatch.mock.calls[1]![0]).toBe(importBatch.mock.calls[0]![0])
  })

  it('drops the failed batch on Back to the review, building a new one next time', async () => {
    const { importBatch } = await renderReview([
      { outcome: 'unauthenticated' },
      { outcome: 'applied' },
    ])
    await unblock()

    await importButton().click()
    await shows('alert', 'Sign in again')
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
