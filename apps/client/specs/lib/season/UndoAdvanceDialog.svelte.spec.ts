import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import type { Batch, SaveBundle, Snapshot } from '@thoross/fm-squad-planner-shared'
import UndoAdvanceDialog from '#lib/season/UndoAdvanceDialog.svelte'
import { advanceDefaults, advanceSeason } from '#lib/season/advance.ts'
import { applied } from './testing/advanced'
import { storedSave } from '#specs/fixtures/storedSave.ts'
import { id } from '#specs/fixtures/utils.ts'
import { loaded } from '#specs/fixtures/loaded.ts'

/** Club A advanced once, with a plan on the created season, loaded with its undo. */
async function harness() {
  const before = storedSave()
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
  await render(UndoAdvanceDialog, { save })
  return { save, doc, snapshot, commit }
}

const UNDO = 'Undo Advance Season: Club A, 2027/28'
const dialog = page.getByRole('alertdialog', { name: 'Undo Advance Season?' })

const openUndo = () => page.getByRole('button', { name: UNDO }).click()

async function confirmUndo() {
  await openUndo()
  await expect.element(dialog.getByText(/This removes/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Undo', exact: true }).click()
}

describe('Undo Advance Season', () => {
  it('is labelled with its club and season', async () => {
    await harness()

    await expect.element(page.getByRole('button', { name: UNDO })).toBeVisible()
  })

  it('shows nothing without an undo', async () => {
    const save = loaded(storedSave())
    await render(UndoAdvanceDialog, { save })

    expect(page.getByRole('button').query()).toBeNull()
    await expect.poll(() => document.body.textContent).not.toContain('Undo')
  })

  it('confirms first, naming what the undo batch removes, starting on Cancel', async () => {
    await harness()

    await openUndo()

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
    const { commit, snapshot } = await harness()

    await confirmUndo()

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
    const { commit } = await harness()
    commit.mockReturnValue({ ok: false, reason: 'reloading' })

    await confirmUndo()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('The undo could not be made. Try again in a moment.')
  })

  it('cancels without undoing', async () => {
    const { commit } = await harness()

    await openUndo()
    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(commit).not.toHaveBeenCalled()
  })
})
