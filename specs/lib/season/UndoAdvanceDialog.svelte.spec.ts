import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import type { Batch, SaveBundle, Snapshot } from '@thoross/fm-squad-planner-shared'
import UndoAdvanceDialog from '#lib/season/UndoAdvanceDialog.svelte'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import { loaded } from '../shell/testing/loaded'
import { id } from '../storage/testing/fixtures'
import { applied, stored } from './testing/advanced'

/** Club A advanced once, with a plan on the created season, loaded with its undo. */
function harness() {
  const before = stored()
  before.clubs[0].name = 'Club A'
  const batch = advanceSeason(before, advanceDefaults(before, before.clubs[0].id))
  const doc: SaveBundle = applied(before, batch)
  const snapshot: Snapshot = batch.snapshot!
  const planId = id()
  doc.transfer_plans.push({
    id: planId,
    season_id: snapshot.created_season_id,
    notes: null,
    version: 1,
  })
  doc.transfer_plan_sales.push({
    id: id(),
    plan_id: planId,
    player_id: doc.players[0].id,
    priority: 'high',
    notes: null,
    version: 1,
  })
  const save = loaded(doc)
  save.snapshot = snapshot
  vi.spyOn(save, 'settledDocument').mockResolvedValue(structuredClone(doc))
  const commit = vi.spyOn(save, 'commit').mockReturnValue({ ok: true })
  render(UndoAdvanceDialog, { save })
  return { save, doc, snapshot, commit }
}

const UNDO = 'Undo Advance Season: Club A, 2027/28'

describe('Undo Advance Season', () => {
  it('is labelled with its club and season', async () => {
    harness()

    await expect.element(page.getByRole('button', { name: UNDO })).toBeVisible()
  })

  it('shows nothing without an undo', async () => {
    const save = loaded(stored())
    render(UndoAdvanceDialog, { save })

    expect(page.getByRole('button').query()).toBeNull()
    await expect.poll(() => document.body.textContent).not.toContain('Undo')
  })

  it('confirms first, naming what the undo batch removes, starting on Cancel', async () => {
    harness()

    await page.getByRole('button', { name: UNDO }).click()

    const dialog = page.getByRole('alertdialog', { name: 'Undo Advance Season?' })
    await expect
      .element(
        dialog.getByText(
          'This removes 2027/28 and its transfer plan: 1 player to sell (Alan Able).',
        ),
      )
      .toBeVisible()
    await expect
      .element(
        dialog.getByText(
          'Club A goes back to 2026/27 and ages count back by one. Changes made since are kept.',
        ),
      )
      .toBeVisible()
    await expect.element(dialog.getByRole('button', { name: 'Cancel' })).toHaveFocus()
  })

  it('sends the very batch the confirm was built from', async () => {
    const { commit, snapshot } = harness()

    await page.getByRole('button', { name: UNDO }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(/This removes/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Undo', exact: true }).click()

    const batch: Batch = commit.mock.calls[0][0]
    // A plain batch, not reactive state: the store clones it into IndexedDB.
    expect(structuredClone(batch)).toEqual(batch)
    expect(batch.consume_snapshot).toBe(true)
    expect(batch.writes.at(-1)).toMatchObject({
      op: 'delete',
      entity: 'season',
      id: snapshot.created_season_id,
    })
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('keeps the confirm open and says why when the undo is refused', async () => {
    const { commit } = harness()
    commit.mockReturnValue({ ok: false, reason: 'reloading' })

    await page.getByRole('button', { name: UNDO }).click()
    const dialog = page.getByRole('alertdialog')
    await expect.element(dialog.getByText(/This removes/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Undo', exact: true }).click()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('The undo could not be made. Try again in a moment.')
  })

  it('cancels without undoing', async () => {
    const { commit } = harness()

    await page.getByRole('button', { name: UNDO }).click()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(commit).not.toHaveBeenCalled()
  })
})
