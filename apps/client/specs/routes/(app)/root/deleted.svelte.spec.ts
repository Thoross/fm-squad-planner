import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test'
import {
  activeName,
  club,
  doc,
  given,
  resetDoc,
  resetStore,
  tabNames,
} from '#specs/fixtures/(app)/+page/utils.ts'

vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) =>
  (await import('../../../utils/mocks.ts')).mockActiveSave(importOriginal),
)
import { activeSave } from '#lib/save/active-save.svelte.ts'
import { shared } from '../../../utils/mocks.ts'
import { type ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'
import { render } from 'vitest-browser-svelte'
import Page from '../../../../src/routes/(app)/+page.svelte'
import { page } from 'vite-plus/test/browser'
import { named } from '#specs/lib/players/testing/named.ts'
import { ENTITY_SCHEMAS } from '@thoross/fm-squad-planner-shared'

const store: ScriptedStore = shared.store

beforeEach(resetDoc(activeSave))

afterEach(resetStore(store))

describe('deleting a formation', () => {
  /** Put the club's first two players on the open formation's chart. */
  function fillChart() {
    const formation = activeSave.activeFormation!
    const [alan, bob] = doc(activeSave).players
    const at = (code: string) =>
      doc(activeSave).formation_positions.find(
        (p) => p.formation_id === formation.id && p.slot_code === code,
      )!
    activeSave.edit(
      [
        [at('GK'), alan, 1],
        [at('DL'), alan, 1],
        [at('ST'), bob, 1],
      ].map(([position, player, rank]) => ({
        op: 'create' as const,
        entity: 'depth_slot' as const,
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: (position as { id: string }).id,
          player_id: (player as { id: string }).id,
          rank,
        }),
      })),
    )
  }

  it('names who leaves the chart, and makes the first remaining tab active', async () => {
    await given(store, activeSave, '4-4-2', '4-2-3-1', '3-4-3')
    activeSave.edit([
      {
        op: 'update',
        entity: 'club',
        row: { ...club(activeSave), active_formation_id: doc(activeSave).formations[1].id },
      },
    ])
    fillChart()
    await render(Page)

    await named('button', 'More').click()
    await named('menuitem', 'Delete…').click()
    const confirm = page.getByRole('alertdialog')
    await expect.element(confirm).toHaveAccessibleName('Delete 4-2-3-1?')
    await expect
      .element(confirm)
      .toHaveAccessibleDescription(
        'Alan Able and Bob Baker leave the chart, and stay in the squad. This can’t be undone.',
      )
    await expect.element(named('button', 'Cancel')).toHaveFocus()
    await named('button', 'Delete formation').click()

    expect(tabNames(page)).toEqual(['4-4-2', '3-4-3'])
    expect(activeName(activeSave)).toBe('4-4-2')
    expect(doc(activeSave).depth_slots).toEqual([])
  })

  it('names one player in the singular', async () => {
    await given(store, activeSave, '4-4-2')
    const formation = activeSave.activeFormation!
    const gk = doc(activeSave).formation_positions.find(
      (p) => p.formation_id === formation.id && p.slot_code === 'GK',
    )!
    activeSave.edit([
      {
        op: 'create',
        entity: 'depth_slot',
        row: ENTITY_SCHEMAS.depth_slot.parse({
          id: crypto.randomUUID(),
          formation_position_id: gk.id,
          player_id: doc(activeSave).players[0].id,
          rank: 1,
        }),
      },
    ])
    await render(Page)

    await named('button', 'More').click()
    await named('menuitem', 'Delete…').click()
    await expect
      .element(page.getByRole('alertdialog'))
      .toHaveAccessibleDescription(
        'Alan Able leaves the chart, and stays in the squad. This can’t be undone.',
      )
  })

  it('returns to the empty state after the last formation', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)

    await named('button', 'More').click()
    await named('menuitem', 'Delete…').click()
    await expect
      .element(page.getByRole('alertdialog'))
      .toHaveAccessibleDescription('Nobody is on its chart. This can’t be undone.')
    await named('button', 'Delete formation').click()

    await expect.element(page.getByText('Pick a shape')).toBeVisible()
    expect(club(activeSave).active_formation_id).toBeNull()
  })

  it('keeps the formation on Cancel', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)
    await named('button', 'More').click()
    await named('menuitem', 'Delete…').click()

    await named('button', 'Cancel').click()

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument()
    expect(tabNames(page)).toEqual(['4-4-2'])
  })

  it('keeps the confirm open when the delete is refused', async () => {
    await given(store, activeSave, '4-4-2')
    await render(Page)
    await named('button', 'More').click()
    await named('menuitem', 'Delete…').click()

    activeSave.reloading = true
    await named('button', 'Delete formation').click()

    await expect.element(page.getByRole('alertdialog')).toBeVisible()
    expect(tabNames(page)).toEqual(['4-4-2'])
  })
})
