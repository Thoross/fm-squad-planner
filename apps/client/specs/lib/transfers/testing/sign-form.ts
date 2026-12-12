import { expect, vi } from 'vite-plus/test'
import { page, userEvent } from 'vite-plus/test/browser'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { named } from '#specs/lib/players/testing/named.ts'
import { fillRatings } from '#specs/lib/players/testing/player-form.ts'
import type { ScriptedStore } from '#specs/lib/save/testing/scripted-store.ts'

export async function submitWithRatings() {
  await fillRatings()
  await userEvent.keyboard('{Enter}')
}

export async function expectCentreBackPrefill(name: string) {
  await expect.element(named('spinbutton', 'Age')).toHaveFocus()
  await expect.element(named('textbox', 'Name')).toHaveValue(name)
  await expect
    .element(named('gridcell', 'DC, Centre-Back'))
    .toHaveAttribute('aria-selected', 'true')
  await expect
    .element(named('button', 'Contract & registration'))
    .toHaveAttribute('aria-expanded', 'true')
}

export async function expectSignedTarget(
  currentDocument: () => SaveBundle,
  store: ScriptedStore,
  targetId: string,
  name: string,
) {
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
  const doc = currentDocument()
  const player = doc.players.find((candidate) => candidate.name === name)
  expect(player).toBeDefined()
  expect(doc.transfer_plan_targets.find((target) => target.id === targetId)).toMatchObject({
    signed_player_id: player!.id,
    signed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  })
  await vi.waitFor(() => expect(store.sent).toHaveLength(1))
  expect(store.sent[0]!.batch.writes.map((write) => [write.op, write.entity])).toEqual([
    ['create', 'player'],
    ['update', 'transfer_plan_target'],
  ])
}
