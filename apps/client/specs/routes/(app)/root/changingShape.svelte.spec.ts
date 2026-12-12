import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import {
  doc,
  drain,
  getActiveNames,
  given,
  resetDoc,
  resetStore,
  tabNames,
} from '#specs/fixtures/(app)/+page/utils.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { shared } from '../../../utils/mocks.ts'
import { page, userEvent } from 'vite-plus/test/browser'
import { named } from '#specs/lib/players/testing/named.ts'

import '../../../../src/routes/layout.css'

const store: ScriptedStore = shared.store

beforeEach(resetDoc(activeSave))

afterEach(resetStore(store))

describe('changing shape', () => {
  const dialog = () => page.getByRole('dialog')
  const announced = () => page.getByTestId('announcer')
  const chosen = () =>
    page
      .getByRole('gridcell', { selected: true })
      .elements()
      .map((el) => (el as HTMLElement).dataset.code)
  const open = () => activeSave.activeFormation!
  const at = (code: string) =>
    doc(activeSave).formation_positions.find(
      (p) => p.formation_id === open().id && p.slot_code === code,
    )
  const namesAt = (code: string) =>
    getActiveNames(activeSave, (s) => s.formation_position_id === at(code)!.id)

  /** A 4-2-3-1 open: Bob Baker at DML, Alan Able at AMC and GK. */
  async function chart() {
    await given(store, activeSave, '4-2-3-1')
    const [alan, bob] = doc(activeSave).players
    activeSave.edit(
      (
        [
          ['DML', bob],
          ['AMC', alan],
          ['GK', alan],
        ] as const
      ).map(([code, player]) => ({
        op: 'create' as const,
        entity: 'depth_slot' as const,
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: at(code)!.id,
          player_id: player.id,
          rank: 1,
        }),
      })),
    )
    await drain(store)
    await render(Page)
    await named('button', 'Change shape…').click()
  }

  it('opens the grid pre-filled with the current eleven, and no Name', async () => {
    await chart()
    await expect.element(dialog()).toHaveAccessibleName('Change shape')
    expect(chosen().sort()).toEqual('GK DL DCL DCR DR DML DMR AML AMC AMR ST'.split(' ').sort())
    expect(page.getByLabelText('Name', { exact: true }).elements()).toHaveLength(0)
    await expect.element(named('button', 'Change shape')).toBeDisabled()
  })

  it('pairs the removed codes with players, greys taken codes, and names who goes to Nobody', async () => {
    await chart()
    await named('button', '4-3-3 (holding DM)').click()
    expect(chosen().sort()).toEqual('GK DL DCL DCR DR DM MCL MCR AML AMR ST'.split(' ').sort())
    await named('button', 'Next: move players').click()

    await expect.element(dialog()).toHaveAccessibleName('Move players')
    const dml = page.getByRole('combobox', { name: 'DML (Bob Baker)' })
    const amc = page.getByRole('combobox', { name: 'AMC (Alan Able)' })
    await expect.element(dml).toHaveFocus()
    await expect.element(dml).toHaveValue('DM')
    await expect.element(amc).toHaveValue('MCL')
    // DMR had nobody, so it has no row.
    expect(dialog().getByRole('combobox').elements()).toHaveLength(2)

    await userEvent.keyboard('{ArrowDown}')
    await expect
      .element(page.getByRole('option', { name: /^MCL/ }))
      .toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')

    await amc.click()
    await userEvent.keyboard('nobody{Enter}')
    await expect
      .element(page.getByRole('dialog').getByRole('status'))
      .toHaveTextContent('Alan Able comes off AMC and stays on the chart elsewhere.')
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(tabNames(page)).toEqual(['4-2-3-1'])
    expect(at('AMC')).toBeUndefined()
    expect(namesAt('DM')).toEqual(['Bob Baker'])
    expect(namesAt('MCL')).toEqual([])
    expect(namesAt('GK')).toEqual(['Alan Able'])
    await expect
      .element(announced())
      .toHaveTextContent('Alan Able comes off AMC and stays on the chart elsewhere.')
    await drain(store)
    expect(store.sent).toEqual([])
  })

  it('moves one position’s players to the code picked for them', async () => {
    await chart()
    await page.getByRole('gridcell', { name: /^AMC,/ }).click()
    await page.getByRole('gridcell', { name: /^AMCR,/ }).click()
    await named('button', 'Next: move players').click()

    await expect
      .element(dialog())
      .toHaveAccessibleDescription(
        'Pick where the players on the position leaving the shape go. They keep their order.',
      )
    const amc = dialog().getByRole('combobox', { name: 'AMC (Alan Able)' })
    await amc.click()
    await userEvent.keyboard('nobody{Enter}')
    await amc.click()
    await userEvent.keyboard('amcr{Enter}')
    await expect.element(amc).toHaveValue('AMCR')
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(namesAt('AMCR')).toEqual(['Alan Able'])
  })

  it('stays open, changes nothing and announces nothing when the change is refused', async () => {
    await chart()
    await page.getByRole('gridcell', { name: /^AML,/ }).click()
    await page.getByRole('gridcell', { name: /^ML,/ }).click()

    activeSave.reloading = true
    await named('button', 'Change shape').click()

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('The save is reloading. Save again in a moment.')
    expect(at('AML')).toBeDefined()
    await expect.element(announced()).toHaveTextContent('')
  })

  it('goes back to the grid from Move players', async () => {
    await chart()
    await named('button', '4-3-3 (holding DM)').click()
    await named('button', 'Next: move players').click()
    await named('button', 'Back').click()
    await expect.element(dialog()).toHaveAccessibleName('Change shape')
    expect(chosen()).toContain('DM')
  })

  it('changes straight away when no removed code has players', async () => {
    await chart()
    // AML is empty, so moving it to ML displaces nobody.
    await page.getByRole('gridcell', { name: /^AML,/ }).click()
    await page.getByRole('gridcell', { name: /^ML,/ }).click()
    await named('button', 'Change shape').click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(at('AML')).toBeUndefined()
    expect(at('ML')).toBeDefined()
    expect(namesAt('DML')).toEqual(['Bob Baker'])
    await expect.element(announced()).toHaveTextContent('4-2-3-1 has its new shape.')
  })
})
