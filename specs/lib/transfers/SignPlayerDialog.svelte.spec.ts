// *Sign a player* on the squad screen, in Chromium over the one active save
// and a scripted store, so the signing goes through the real queue.
import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import SignPlayerDialog from '#lib/transfers/SignPlayerDialog.svelte'
import { named } from '../players/testing/named.ts'
import { appliedFor, type ScriptedStore } from '../save/testing/scripted-store'
import { plannerSave, withPlan } from './testing/plan'

const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../save/testing/scripted-store')
  const { plannerSave } = await import('./testing/plan')
  const store = scriptedStore()
  shared.store = store
  const bundle = plannerSave()
  vi.mocked(store.loadSave).mockImplementation(() =>
    Promise.resolve({ revision: 0, document: structuredClone(bundle) }),
  )
  return {
    ...actual,
    activeSave: actual.createActiveSave({
      select: () => Promise.resolve({ mode: 'local' as const, store, saveId: bundle.save.id }),
    }),
  }
})

const { store } = shared

/** Load `doc` as the active save, as the store last returned it. */
function load(doc: SaveBundle): void {
  activeSave.current = { revision: 0, document: doc }
}

beforeEach(async () => {
  await activeSave.boot()
  await activeSave.settled()
  load(plannerSave())
})
afterEach(() =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, 1))
    }
    expect(activeSave.saving).toBe('idle')
  }),
)

const doc = () => activeSave.current!.document
const clubId = () => doc().clubs[0]!.id
const picker = () => named('combobox', 'Target to sign')

function open(save: SaveBundle) {
  load(save)
  render(SignPlayerDialog, { props: { clubId: clubId() } })
  return userEvent.click(named('button', 'Sign a player…'))
}

const planned = () =>
  withPlan(plannerSave(), '2027/28', {
    targets: [
      { name: 'Low Target', priority: 'low' },
      { name: 'Marc Guéhi', position_group: 'Centre-Back', priority: 'high' },
      { position_group: 'Full-Back' },
      { name: 'Done Deal', signed_at: '2027-08-14' },
    ],
  })

async function rate() {
  await userEvent.click(named('slider', 'Current ability'))
  await userEvent.keyboard('3')
  await userEvent.click(named('slider', 'Potential'))
  await userEvent.keyboard('4')
}

describe('the picker', () => {
  it('lists the active season’s outstanding targets, by priority', async () => {
    await open(planned())

    await expect.element(picker()).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}')
    const options = page
      .getByRole('option')
      .elements()
      .map((o) => o.textContent.replace(/\s+/g, ' ').trim())
    expect(options).toEqual(['Marc Guéhi Centre-Back', 'Full-Back', 'Low Target'])
  })

  it('says the season has no plan, leaving out other seasons’ targets', async () => {
    await open(withPlan(plannerSave(), '2026/27', { targets: [{ name: 'Last Year' }] }))

    await expect
      .element(page.getByText(/There is no transfer plan for 2027\/28, so there is no buy list/))
      .toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Start one in the transfer plan' }))
      .toHaveAttribute('href', '/transfers')
    await expect.element(page.getByText(/or\s+use Add player/)).toBeVisible()
    expect(picker().query()).toBeNull()
  })

  it('says so when everyone on the buy list is signed', async () => {
    await open(
      withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Done', signed_at: '2027-08-14' }] }),
    )

    await expect
      .element(page.getByText(/Nobody is left to sign on the 2027\/28 buy list\./))
      .toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Add targets in the transfer plan' }))
      .toHaveAttribute('href', '/transfers')
    expect(picker().query()).toBeNull()
  })

  it('points to season settings while the club has no active season', async () => {
    const save = planned()
    save.clubs[0]!.active_season_id = null
    await open(save)

    await expect.element(page.getByText(/no active season, so there is no buy list/)).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Set one up in season settings' }))
      .toHaveAttribute('href', '/settings')
  })
})

describe('the form', () => {
  it('opens on the chosen target in the sign entry', async () => {
    await open(planned())

    await userEvent.keyboard('marc{Enter}')

    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')
    await expect
      .element(named('gridcell', 'DC, Centre-Back'))
      .toHaveAttribute('aria-selected', 'true')
    await expect
      .element(named('button', 'Contract & registration'))
      .toHaveAttribute('aria-expanded', 'true')
  })

  it('opens a position-only target on Name, its two-sided position left to pick', async () => {
    await open(planned())

    await userEvent.keyboard('full-back{Enter}')

    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveFocus()
    await expect
      .element(named('gridcell', 'DR, Full-Back'))
      .toHaveAttribute('aria-selected', 'false')
  })

  it('goes back to the picker on Esc, keeping a dirty draft for that target', async () => {
    await open(planned())

    await userEvent.keyboard('marc{Enter}')
    await userEvent.keyboard('24{Escape}')

    await expect.element(picker()).toHaveFocus()
    await expect
      .element(page.getByText('Your draft for Marc Guéhi is kept. Choose it to carry on.'))
      .toBeVisible()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).not.toBeInTheDocument()

    await userEvent.keyboard('low{Enter}')
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(null)
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('status')).toHaveTextContent('')

    await userEvent.keyboard('marc{Enter}')
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(24)

    // Undone back to the target as it opened, the draft is no longer kept.
    await userEvent.clear(page.getByRole('spinbutton', { name: 'Age' }))
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('status')).toHaveTextContent('')
    await userEvent.keyboard('marc{Enter}')
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(null)
  })

  it('drops a clean form on Esc, with nothing to say', async () => {
    await open(planned())

    await userEvent.keyboard('marc{Enter}')
    await userEvent.keyboard('{Escape}')

    await expect.element(picker()).toHaveFocus()
    await expect.element(page.getByRole('status')).toHaveTextContent('')
  })

  it('makes the player, marks the target signed and closes', async () => {
    await open(planned())
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.keyboard('marc{Enter}')
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()
    const player = doc().players.find((p) => p.name === 'Marc Guéhi')!
    expect(doc().transfer_plan_targets.find((t) => t.id === target.id)).toMatchObject({
      signed_player_id: player.id,
      signed_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    })
    await vi.waitFor(() => expect(store.sent).toHaveLength(1))
    expect(store.sent[0]!.batch.writes.map((w) => [w.op, w.entity])).toEqual([
      ['create', 'player'],
      ['update', 'transfer_plan_target'],
    ])

    // A signed target is no longer offered.
    await userEvent.click(named('button', 'Sign a player…'))
    await userEvent.click(picker())
    await expect.element(page.getByRole('option', { name: /Marc Guéhi/ })).not.toBeInTheDocument()
  })

  it('keeps the form open on a refused save', async () => {
    await open(planned())

    await userEvent.keyboard('full-back{Enter}')
    await userEvent.keyboard('Ben White')
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByText('A player needs at least one position')).toBeVisible()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(store.sent).toHaveLength(0)
  })

  it('drops a kept draft when the dialog closes', async () => {
    await open(planned())

    await userEvent.keyboard('marc{Enter}')
    await userEvent.keyboard('24{Escape}')
    await userEvent.keyboard('{Escape}')
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(named('button', 'Sign a player…'))
    await expect.element(page.getByRole('status')).toHaveTextContent('')
    await userEvent.keyboard('marc{Enter}')
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(null)
  })

  it('refuses a target signed while the form was open, and stays open', async () => {
    await open(planned())
    const target = doc().transfer_plan_targets.find((t) => t.name === 'Marc Guéhi')!

    await userEvent.keyboard('marc{Enter}')
    activeSave.edit([
      { op: 'update', entity: 'transfer_plan_target', row: { ...target, signed_at: '2027-08-01' } },
    ])
    await rate()
    await userEvent.keyboard('{Enter}')

    await expect.element(page.getByText('This target is already signed.')).toBeVisible()
    await expect.element(page.getByRole('dialog')).toBeVisible()
    expect(doc().players.some((p) => p.name === 'Marc Guéhi')).toBe(false)
  })
})
