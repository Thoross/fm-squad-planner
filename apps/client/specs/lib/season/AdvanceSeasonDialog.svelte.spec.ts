import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import type { Batch, SaveBundle } from '@thoross/fm-squad-planner-shared'
import AdvanceSeasonDialog from '#lib/season/AdvanceSeasonDialog.svelte'
import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
import { snapshotFor } from '../storage/testing/fixtures'
import { storedSave } from '#specs/fixtures/storedSave.ts'
import { loaded } from '#specs/fixtures/loaded.ts'
import { addonsOf } from '#specs/utils/input-group.ts'

/** A loaded save whose dialog builds over `doc` and records what it commits. */
async function harness(doc: SaveBundle = storedSave()) {
  const save: ActiveSave = loaded(doc)
  vi.spyOn(save, 'settledDocument').mockResolvedValue(structuredClone(doc))
  const commit = vi.spyOn(save, 'commit').mockReturnValue({ ok: true })
  await render(AdvanceSeasonDialog, { save })
  return { save, doc, commit }
}

const committed = (commit: Awaited<ReturnType<typeof harness>>['commit']): Batch =>
  commit.mock.calls[0][0]

async function open() {
  await page.getByRole('button', { name: 'Advance Season' }).click()
  return page.getByRole('dialog', { name: 'Advance Season' })
}

describe('Advance Season', () => {
  it('asks for the new season, every answer defaulting from the previous one', async () => {
    const doc = storedSave()
    Object.assign(doc.seasons[0], {
      league_name: 'Premier League',
      wage_budget: 90000,
      wage_budget_period: 'per_week',
    })
    await harness(doc)

    const dialog = await open()

    await expect.element(dialog.getByLabelText('Season', { exact: true })).toHaveValue('2027/28')
    await expect.element(dialog.getByLabelText('Starts')).toHaveTextContent('1/7/2027')
    await expect.element(dialog.getByLabelText('Ends')).toHaveTextContent('30/6/2028')
    await expect.element(dialog.getByLabelText('League')).toHaveValue('Premier League')
    await expect.element(dialog.getByLabelText('Wage budget')).toHaveValue(90000)
    await expect
      .element(dialog.getByRole('combobox', { name: 'Budget period' }))
      .toHaveValue('Per week')
    await expect
      .element(dialog.getByText('Start the next season. Every player’s age goes up by one.'))
      .toBeVisible()
  })

  it('shows the save’s currency before the wage budget', async () => {
    const doc = storedSave()
    doc.save.display_currency = 'USD'
    await harness(doc)

    const dialog = await open()

    expect(addonsOf(dialog.getByLabelText('Wage budget'))).toEqual(['$'])
  })

  it('offers the previous season’s registration limits and toggles to edit', async () => {
    const doc = storedSave()
    Object.assign(doc.seasons[0], { squad_max: 25, counts_u21: false })
    const { commit } = await harness(doc)

    const dialog = await open()
    const limits = dialog.getByRole('button', { name: 'Registration limits' })
    await expect.element(limits).toHaveAttribute('aria-expanded', 'false')
    await limits.click()
    await expect.element(limits).toHaveAttribute('aria-expanded', 'true')
    const squadMax = dialog.getByLabelText('Squad maximum')
    await expect.element(squadMax).toHaveValue(25)
    await expect.element(dialog.getByLabelText('Foreign players')).toHaveValue(null)
    const u21 = dialog.getByRole('checkbox', { name: 'Under-21s count' })
    await expect.element(u21).not.toBeChecked()
    await expect.element(dialog.getByRole('checkbox', { name: 'Under-18s count' })).toBeChecked()

    await squadMax.fill('')
    await dialog.getByLabelText('Loaned in').fill('4')
    await u21.click()
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    expect(committed(commit).writes[0]).toMatchObject({
      row: { squad_max: null, loaned_in_max: 4, counts_u21: true },
    })
  })

  it('advances on one confirmation, staying put', async () => {
    const { commit, doc, save } = await harness()

    const dialog = await open()
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    const batch = committed(commit)
    // A plain batch, not reactive state: the store clones it into IndexedDB.
    expect(structuredClone(batch)).toEqual(batch)
    expect(batch.snapshot).toMatchObject({
      club_id: doc.clubs[0].id,
      previous_season_id: doc.seasons[0].id,
    })
    expect(batch.writes[0]).toMatchObject({
      op: 'create',
      entity: 'season',
      row: { label: '2027/28', start_date: '2027-07-01', end_date: '2028-06-30' },
    })
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    expect(save.settledDocument).toHaveBeenCalledOnce()
  })

  it('takes the answers given', async () => {
    const { commit } = await harness()

    const dialog = await open()
    await dialog.getByLabelText('Season', { exact: true }).fill('Year 2')
    await dialog.getByLabelText('League').fill('  Championship ')
    await dialog.getByLabelText('Wage budget').fill('1200000')
    await dialog.getByRole('combobox', { name: 'Budget period' }).click()
    await page.getByRole('option', { name: 'Per annum' }).click()
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    expect(committed(commit).writes[0]).toMatchObject({
      row: {
        label: 'Year 2',
        league_name: 'Championship',
        wage_budget: 1200000,
        wage_budget_period: 'per_annum',
      },
    })
  })

  it('stores no league or budget when they are cleared', async () => {
    const doc = storedSave()
    Object.assign(doc.seasons[0], {
      league_name: 'Premier League',
      wage_budget: 90000,
      wage_budget_period: 'per_week',
    })
    const { commit } = await harness(doc)

    const dialog = await open()
    await dialog.getByLabelText('League').fill(' ')
    await dialog.getByLabelText('Wage budget').fill('')
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    expect(committed(commit).writes[0]).toMatchObject({
      row: { league_name: null, wage_budget: null, wage_budget_period: null },
    })
  })

  it('takes new dates and keeps the dialog open on a refusal, saying why', async () => {
    const { commit } = await harness()
    commit.mockReturnValue({
      ok: false,
      reason: 'invalid',
      rejections: [
        {
          entity: 'season',
          id: null,
          label: null,
          index: null,
          rule: 'duplicate',
          path: [],
          message: '2027/28 overlaps 2026/27 at the same club.',
        },
      ],
    })

    const dialog = await open()
    await dialog.getByLabelText('Starts').click()
    await page.getByRole('button', { name: /(^|\s)2 July 2027/ }).click()
    await dialog.getByLabelText('Ends').click()
    await page.getByRole('button', { name: /(^|\s)29 June 2028/ }).click()
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    expect(committed(commit).writes[0]).toMatchObject({
      row: { start_date: '2027-07-02', end_date: '2028-06-29' },
    })
    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('2027/28 overlaps 2026/27 at the same club.')
  })

  it('says when the edit could not be made while the save reloads', async () => {
    const { commit } = await harness()
    commit.mockReturnValue({ ok: false, reason: 'reloading' })

    const dialog = await open()
    await dialog.getByRole('button', { name: 'Advance Season' }).click()

    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Your save is reloading. Try again in a moment.')
  })

  it('flags contracts lapsed by the new season, removing nobody', async () => {
    const doc = storedSave()
    doc.players[0].contract_expiry = '2027-06-30'
    await harness(doc)

    const dialog = await open()

    await expect
      .element(
        dialog.getByText('Contracts lapsed by the new season: Alan Able. They stay in the squad.'),
      )
      .toBeVisible()
  })

  it('says it replaces the one undo when one exists', async () => {
    const doc = storedSave()
    doc.clubs[0].name = 'Club A'
    const created = { ...doc.seasons[0], id: crypto.randomUUID(), label: '2027/28' }
    doc.seasons.push(created)
    const { save } = await harness(doc)
    save.snapshot = snapshotFor(doc.clubs[0], created)

    const dialog = await open()

    await expect
      .element(dialog.getByText('This replaces the undo for Club A → 2027/28'))
      .toBeVisible()
  })

  it('cancels without advancing', async () => {
    const { commit } = await harness()

    await open()
    await userEvent.keyboard('{Escape}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    expect(commit).not.toHaveBeenCalled()
  })
})
