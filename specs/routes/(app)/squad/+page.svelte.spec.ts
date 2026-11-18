import { page, userEvent } from 'vitest/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../../src/routes/layout.css'
import { activeSave } from '#lib/save/active-save.svelte.ts'
import type * as ActiveSaveModule from '#lib/save/active-save.svelte.ts'
import Page from '../../../../src/routes/(app)/squad/+page.svelte'
import { appliedFor, type ScriptedStore } from '../../../lib/save/testing/scripted-store'
import { player } from '../../../lib/storage/testing/fixtures'
import { named } from '../../../lib/players/testing/named.ts'

// The one active save, over a scripted store that loads a fixture save of two
// players, so adding one goes through the real queue.
const shared = vi.hoisted(() => ({ store: null as unknown as ScriptedStore }))
vi.mock('#lib/save/active-save.svelte.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ActiveSaveModule>()
  const { scriptedStore } = await import('../../../lib/save/testing/scripted-store')
  const { newSave } = await import('../../../lib/storage/testing/fixtures')
  const store = scriptedStore()
  shared.store = store
  const bundle = newSave()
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

beforeEach(() => activeSave.boot())
afterEach(() =>
  vi.waitFor(() => {
    for (const sent of store.sent.splice(0)) {
      sent.resolve(appliedFor(sent.batch, 1))
    }
    expect(activeSave.saving).toBe('idle')
  }),
)

const search = () => named('combobox', 'Find or add a player')
const dialog = () => page.getByRole('dialog', { name: 'Add player' })
const age = () => page.getByRole('spinbutton', { name: 'Age' })
const status = () => dialog().getByRole('status')
const rowNames = () =>
  page
    .getByRole('rowheader')
    .elements()
    .map((th) => th.textContent)

/** Open the dialog and choose Create for `name`. */
async function create(name: string) {
  await userEvent.click(named('button', 'Add player'))
  await expect.element(search()).toHaveFocus()
  await userEvent.keyboard(`${name}{Enter}`)
  await expect.element(age()).toHaveFocus()
}

describe('the squad list', () => {
  it("lists the active club's players", async () => {
    const players = activeSave.current!.document.players
    const elsewhere = player(crypto.randomUUID(), 'At Another Club')
    activeSave.current!.document.players = [...players, elsewhere]
    render(Page)

    await expect.element(page.getByRole('table')).toBeVisible()
    expect(rowNames()).toEqual(['Alan Able', 'Bob Baker'])
    // A club the save doesn't have would make every later edit invalid.
    activeSave.current!.document.players = players
  })

  it('offers import when the squad is empty', async () => {
    const players = activeSave.current!.document.players
    activeSave.current!.document.players = []
    render(Page)

    await expect.element(page.getByText('No players yet.')).toBeVisible()
    await expect
      .element(page.getByRole('link', { name: 'Import a squad from FM' }))
      .toHaveAttribute('href', '/import')
    activeSave.current!.document.players = players
  })

  it('shows an empty squad, and no Add player, before a save is loaded', async () => {
    const loaded = activeSave.current
    activeSave.current = null
    render(Page)

    await expect.element(page.getByText('No players yet.')).toBeVisible()
    expect(named('button', 'Add player').query()).toBeNull()
    activeSave.current = loaded
  })
})

describe('adding a player', () => {
  it('unfolds the form from the Create row, and lists the saved player', async () => {
    render(Page)
    await create('Marc Guéhi')
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Marc Guéhi')

    await userEvent.keyboard('24')
    await userEvent.tab()
    await userEvent.keyboard('england{Enter}')
    // A picked nation adds its × to the run, then comes the Ratings header.
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.keyboard('3')
    await userEvent.tab()
    await userEvent.tab()
    await userEvent.keyboard('4')
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}{Enter}')

    // Enter is Save player, which closes the dialog.
    await expect.element(dialog()).not.toBeInTheDocument()

    const row = page.getByRole('row').filter({ hasText: 'Marc Guéhi' })
    await expect.element(row.getByRole('cell').nth(0)).toHaveTextContent('24')
    await expect.element(row.getByRole('img', { name: 'England' })).toHaveTextContent('ENG')
    await expect.element(row.getByRole('cell').nth(2)).toHaveTextContent('D (C)')
    await expect.element(row.getByRole('img', { name: '3 FT' })).toBeVisible()
    await expect.element(row.getByRole('img', { name: '4' })).toBeVisible()
    expect(store.sent.at(-1)?.batch.writes[0]).toMatchObject({
      op: 'create',
      entity: 'player',
      positions: ['DC'],
    })
  })

  it('saves and opens a blank form from Save and add another player', async () => {
    render(Page)
    await create('Jordan Pickford')
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('3')
    named('slider', 'Potential').element().focus()
    await userEvent.keyboard('4')
    named('gridcell', 'GK, Goalkeeper').element().focus()
    await userEvent.keyboard(' ')
    await userEvent.click(named('button', 'Save and add another player'))

    await expect.element(status()).toHaveTextContent('Jordan Pickford added.')
    const name = page.getByRole('textbox', { name: 'Name' })
    await expect.element(name).toHaveFocus()
    await expect.element(name).toHaveValue('')
    await expect.element(age()).toHaveValue(null)
    await expect.element(page.getByRole('rowheader', { name: 'Jordan Pickford' })).toBeVisible()
  })

  it('opens the form from the Create link, on an empty Name', async () => {
    render(Page)
    await userEvent.click(named('button', 'Add player'))
    await expect.element(search()).toHaveFocus()
    await userEvent.click(named('button', 'Create a new player'))

    const name = page.getByRole('textbox', { name: 'Name' })
    await expect.element(name).toHaveFocus()
    await expect.element(name).toHaveValue('')
  })

  it('offers no Create for a player already in the squad', async () => {
    render(Page)
    await userEvent.click(named('button', 'Add player'))
    await userEvent.keyboard('Alan Able{Enter}')
    await expect.element(status()).toHaveTextContent('Alan Able is already in the squad.')
    expect(age().query()).toBeNull()
  })

  it('goes back to the search on Esc, dropping a clean draft', async () => {
    render(Page)
    await create('Clean Slate')
    await userEvent.keyboard('{Escape}')

    await expect.element(search()).toHaveFocus()
    await expect.element(dialog()).toBeVisible()
    await expect.element(status()).toHaveTextContent('')

    await userEvent.keyboard('Clean Slate{Enter}')
    await expect.element(age()).toHaveValue(null)
  })

  it('keeps a dirty draft, and restores it on the next Create with the new name', async () => {
    render(Page)
    await create('Jarrad')
    await userEvent.keyboard('24{Escape}')

    await expect
      .element(status())
      .toHaveTextContent('Your draft is kept. Choose Create to carry on.')
    await userEvent.keyboard('Jarrad Branthwaite{Enter}')
    await expect.element(age()).toHaveValue(24)
    await expect
      .element(page.getByRole('textbox', { name: 'Name' }))
      .toHaveValue('Jarrad Branthwaite')
  })

  it('keeps the form open when the save refuses the player', async () => {
    render(Page)
    await create('Reload Refused')
    named('slider', 'Current ability').element().focus()
    await userEvent.keyboard('3')
    named('slider', 'Potential').element().focus()
    await userEvent.keyboard('4')
    named('gridcell', 'DC, Centre-Back').element().focus()
    await userEvent.keyboard('{Shift>} {/Shift}')
    activeSave.reloading = true
    await userEvent.keyboard('{Enter}')
    activeSave.reloading = false

    await expect
      .element(page.getByText('The save is reloading. Save again in a moment.'))
      .toBeVisible()
    await expect.element(named('button', 'Save player')).toHaveFocus()
    await expect.element(status()).toHaveTextContent('')
  })

  it('drops the kept draft when the dialog closes', async () => {
    render(Page)
    await create('Jarrad')
    await userEvent.keyboard('24{Escape}')
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).not.toBeInTheDocument()

    await create('Jarrad')
    await expect.element(age()).toHaveValue(null)
  })
})
