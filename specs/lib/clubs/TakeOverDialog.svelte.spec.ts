import { page } from 'vitest/browser'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { goto } from '$app/navigation'
import TakeOverDialog from '#lib/clubs/TakeOverDialog.svelte'
import { PRESETS } from '#lib/formations/presets.ts'
import type { Edit } from '#lib/save/write-queue.ts'
import { takeGridOnArrival } from '#lib/shell/arrival.ts'
import { stored } from '../season/testing/advanced'
import { loaded } from '../shell/testing/loaded'

vi.mock('$app/navigation', () => ({ goto: vi.fn(() => Promise.resolve()) }))

beforeEach(() => {
  vi.mocked(goto).mockClear()
  takeGridOnArrival()
})

function journeyman(): SaveBundle {
  const doc = stored()
  doc.save.save_type = 'journeyman'
  return doc
}

/** The dialog open over `doc`, recording what it edits. */
function harness(doc: SaveBundle = journeyman()) {
  const save = loaded(doc)
  const edit = vi.spyOn(save, 'edit').mockReturnValue({ ok: true })
  render(TakeOverDialog, { save, open: true })
  const dialog = page.getByRole('dialog', { name: 'Take over a new club' })
  return { save, edit, dialog }
}

const edited = (edit: ReturnType<typeof harness>['edit']): readonly Edit[] => edit.mock.calls[0][0]

const created = (edits: readonly Edit[], entity: string) => {
  const edit = edits.find((e) => e.op === 'create' && e.entity === entity)
  return edit?.op === 'create' ? (edit.row as Record<string, unknown>) : undefined
}

async function pickDate(name: string, date: string) {
  await page.getByLabelText(name, { exact: true }).click()
  await page.getByRole('button', { name: new RegExp(`(^|\\s)${date}$`) }).click()
}

describe('Take over a new club', () => {
  it('asks a single-club save to become journeyman first', async () => {
    const { dialog } = harness(stored())

    await expect.element(dialog.getByText(/makes it a journeyman save/)).toBeVisible()
    expect(dialog.getByLabelText('Club name').query()).toBeNull()

    await dialog.getByRole('button', { name: 'Make it journeyman' }).click()

    await expect.element(dialog.getByLabelText('Club name')).toBeVisible()
  })

  it('makes the save journeyman in the take-over batch', async () => {
    const { dialog, edit } = harness(stored())

    await dialog.getByRole('button', { name: 'Make it journeyman' }).click()
    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('button', { name: 'Take over' }).click()

    expect(edit).toHaveBeenCalledTimes(1)
    const save = edited(edit).find((e) => e.entity === 'save')!
    expect(save.op === 'update' && save.row).toMatchObject({ save_type: 'journeyman' })
  })

  it('starts from the active club’s season, the tenure at its start, the league blank', async () => {
    const doc = journeyman()
    doc.seasons[0].league_name = 'League One'
    const { dialog } = harness(doc)

    await expect.element(dialog.getByLabelText('Club name')).toHaveValue('')
    await expect.element(dialog.getByLabelText('League')).toHaveValue('')
    await expect.element(dialog.getByLabelText('Season', { exact: true })).toHaveValue('2026/27')
    await expect.element(dialog.getByLabelText('Starts')).toHaveTextContent('1 Jul 2026')
    await expect.element(dialog.getByLabelText('Ends')).toHaveTextContent('30 Jun 2027')
    await expect.element(dialog.getByLabelText('Took charge')).toHaveTextContent('1 Jul 2026')
    await expect.element(dialog.getByLabelText('Left Test United')).toHaveTextContent('1 Jul 2026')
    await expect
      .element(dialog.getByRole('radio', { name: 'Import from FM' }))
      .toHaveAttribute('aria-checked', 'true')
  })

  it('moves the tenure with the season start, and the leaving day with the tenure, until edited', async () => {
    harness()

    await pickDate('Starts', '15 July 2026')
    await expect.element(page.getByLabelText('Took charge')).toHaveTextContent('15 Jul 2026')
    await expect.element(page.getByLabelText('Left Test United')).toHaveTextContent('15 Jul 2026')

    await pickDate('Left Test United', '10 July 2026')
    await pickDate('Took charge', '20 July 2026')
    await expect.element(page.getByLabelText('Left Test United')).toHaveTextContent('10 Jul 2026')

    await pickDate('Starts', '5 July 2026')
    await expect.element(page.getByLabelText('Took charge')).toHaveTextContent('20 Jul 2026')
  })

  it('asks for no leaving day when no club is still in post', async () => {
    const doc = journeyman()
    doc.clubs[0].tenure_end = '2027-01-12'
    const { dialog } = harness(doc)

    await expect.element(dialog.getByLabelText('Took charge')).toBeVisible()
    expect(dialog.getByLabelText(/^Left /).query()).toBeNull()
  })

  it('takes over as one edit and goes to import when the squad comes from FM', async () => {
    const { dialog, edit } = harness()

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByLabelText('League').fill('Serie B')
    await dialog.getByLabelText('Season', { exact: true }).fill('2026-27')
    await pickDate('Ends', '31 May 2027')
    await dialog.getByRole('button', { name: 'Take over' }).click()

    expect(edit).toHaveBeenCalledTimes(1)
    const edits = edited(edit)
    expect(created(edits, 'club')).toMatchObject({ name: 'New Town', league_name: 'Serie B' })
    expect(created(edits, 'season')).toMatchObject({ label: '2026-27', end_date: '2027-05-31' })
    expect(created(edits, 'formation')).toBeUndefined()
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/import'))
    await expect.element(dialog).not.toBeInTheDocument()
  })

  it('writes the picked preset and goes to the depth chart when built by hand', async () => {
    const { dialog, edit } = harness()

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('radio', { name: 'Build it by hand' }).click()
    await dialog.getByRole('combobox', { name: 'Formation' }).click()
    await page.getByRole('option', { name: PRESETS[1].name, exact: true }).click()
    await dialog.getByRole('button', { name: 'Take over' }).click()

    expect(created(edited(edit), 'formation')).toMatchObject({ name: PRESETS[1].name })
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(takeGridOnArrival()).toBe(false)
  })

  it('opens the grid on the depth chart for Custom…', async () => {
    const { dialog, edit } = harness()

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('radio', { name: 'Build it by hand' }).click()
    await dialog.getByRole('combobox', { name: 'Formation' }).click()
    await page.getByRole('option', { name: 'Custom…' }).click()
    await dialog.getByRole('button', { name: 'Take over' }).click()

    expect(created(edited(edit), 'formation')).toBeUndefined()
    await vi.waitFor(() => expect(goto).toHaveBeenCalledWith('/'))
    expect(takeGridOnArrival()).toBe(true)
  })

  it('builds over the save as it stands when submitted, not as it was opened', async () => {
    const { save, dialog, edit } = harness()
    const reloaded = $state.snapshot(save.current!.document) as SaveBundle
    reloaded.save.manager_name = 'Changed Elsewhere'
    save.current = { revision: 1, document: reloaded }

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('button', { name: 'Take over' }).click()

    const row = edited(edit).find((e) => e.entity === 'save')
    expect(row?.op === 'update' && row.row).toMatchObject({ manager_name: 'Changed Elsewhere' })
  })

  it('asks for the club’s name, sending nothing without it', async () => {
    const { dialog, edit } = harness()

    await dialog.getByRole('button', { name: 'Take over' }).click()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Name the club you are taking over.')
    expect(edit).not.toHaveBeenCalled()
  })

  it('shows what the save refuses, and stays open', async () => {
    const { dialog, edit } = harness()
    edit.mockReturnValue({
      ok: false,
      reason: 'invalid',
      rejections: [{ message: 'Tenure ends before it starts.' } as never],
    })

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('button', { name: 'Take over' }).click()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Tenure ends before it starts.')
    expect(goto).not.toHaveBeenCalled()
  })

  it('asks to try again while the save reloads', async () => {
    const { dialog, edit } = harness()
    edit.mockReturnValue({ ok: false, reason: 'reloading' })

    await dialog.getByLabelText('Club name').fill('New Town')
    await dialog.getByRole('button', { name: 'Take over' }).click()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Your save is reloading. Try again in a moment.')
  })

  it('cancels from either step', async () => {
    const { dialog } = harness(stored())

    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await expect.element(dialog).not.toBeInTheDocument()
  })
})
