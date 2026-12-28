// The depth chart's pickers (ADR 0007 §1): the one select in a modal, opened
// with its list open, and the player picker's Create row unfolding the create
// form in place. In real Chromium.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import PickerDialog from '#lib/depth-chart/PickerDialog.svelte'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import type { EditResult } from '#lib/save/active-save.svelte.ts'
import { player } from '#specs/fixtures/utils.ts'

const OPTIONS = [
  { key: 'kai', label: 'Kai Havertz', detail: 'unassigned' },
  { key: 'ethan', label: 'Ethan Nwaneri', detail: 'AMR #1' },
]

/** The button the picker gives focus back to. */
function origin() {
  const button = document.createElement('button')
  button.id = 'opener'
  button.textContent = 'Opener'
  document.body.append(button)
  return button
}

afterEach(() => document.getElementById('opener')?.remove())

async function renderPicker(withCreate = false, result: EditResult = { ok: true }) {
  origin()
  const props = {
    open: true,
    title: 'Who plays AMC #2?',
    label: 'Player',
    options: OPTIONS,
    onpick: vi.fn(),
    returnFocus: 'opener',
    create: withCreate
      ? {
          slotCode: 'AMC',
          clubId: crypto.randomUUID(),
          squad: [
            { player: player(crypto.randomUUID(), 'Gabriel Jesus'), positions: ['ST'] as const },
          ],
          currency: 'GBP',
          seasonEnd: '2027-06-30',
          wagePeriod: 'per_week' as const,
          onsave: vi.fn<(added: PlayerWithPositions) => EditResult>(() => result),
        }
      : undefined,
  }
  const screen = await render(PickerDialog, props)
  return Object.assign(props, { screen })
}

const search = () => page.getByRole('combobox', { name: 'Player' })
const dialog = () => page.getByRole('dialog', { name: 'Who plays AMC #2?' })

describe('a picker', () => {
  it('opens with its list open and focus in the search', async () => {
    await renderPicker()
    await expect.element(dialog()).toBeVisible()
    await expect.element(search()).toHaveFocus()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(page.getByRole('option', { name: /Kai Havertz/ })).toBeVisible()
  })

  it('hands back the pick, closes, and gives focus back to what opened it', async () => {
    const props = await renderPicker()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(props.onpick).toHaveBeenCalledWith('ethan')
    await expect.element(dialog()).not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })

  it('closes on Esc once the list is closed, picking nothing', async () => {
    const props = await renderPicker()
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).toBeVisible()
    await userEvent.keyboard('{Escape}')
    await expect.element(dialog()).not.toBeInTheDocument()
    expect(props.onpick).not.toHaveBeenCalled()
    await expect.element(page.getByRole('button', { name: 'Opener' })).toHaveFocus()
  })

  it('has no Create row unless it is the player picker', async () => {
    await renderPicker()
    await userEvent.keyboard('Nobody')
    await expect.element(page.getByRole('option', { name: /Create/ })).not.toBeInTheDocument()
  })
})

describe('Create, from the player picker', () => {
  async function created(result?: EditResult) {
    const props = await renderPicker(true, result)
    await expect.element(search()).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('Gabriel Jesus')
    await userEvent.click(page.getByRole('option', { name: /Create "Gabriel Jesus"/ }))
    return props
  }

  it('unfolds the form in place with the name and the slot’s position, focus on Age', async () => {
    await created()
    await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Gabriel Jesus')
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await expect
      .element(page.getByRole('gridcell', { name: /^AMC,/ }))
      .toHaveAttribute('aria-selected', 'true')
  })

  it('warns when the name is already in the squad', async () => {
    await created()
    await expect
      .element(page.getByText(/^Gabriel Jesus \(24, ST \(C\)\) is already in the squad/))
      .toBeVisible()
  })

  it('comes back to the search on Esc, keeping a dirty draft', async () => {
    await created()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await userEvent.keyboard('21{Escape}')
    await expect.element(search()).toHaveFocus()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).not.toBeInTheDocument()
    await expect.element(page.getByText('Your draft is kept.', { exact: false })).toBeVisible()
    await userEvent.keyboard('Gabriel Jesus')
    await userEvent.click(page.getByRole('option', { name: /Create "Gabriel Jesus"/ }))
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(21)
  })

  it('drops a kept draft when a pick closes the picker', async () => {
    const props = await created()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await userEvent.keyboard('21{Escape}')
    await expect.element(page.getByText('Your draft is kept.', { exact: false })).toBeVisible()
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.element(dialog()).not.toBeInTheDocument()

    await props.screen.rerender({ open: true })
    await expect.element(search()).toHaveFocus()
    await expect
      .element(page.getByText('Your draft is kept.', { exact: false }))
      .not.toBeInTheDocument()
    await userEvent.keyboard('Gabriel Jesus')
    await userEvent.click(page.getByRole('option', { name: /Create "Gabriel Jesus"/ }))
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveValue(null)
  })

  it('drops a clean draft on Esc', async () => {
    await created()
    await expect.element(page.getByRole('spinbutton', { name: 'Age' })).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await expect.element(search()).toHaveFocus()
    await expect
      .element(page.getByText('Your draft is kept.', { exact: false }))
      .not.toBeInTheDocument()
  })

  /** Fill the ratings the form needs, then save. */
  async function saveIt() {
    await userEvent.keyboard('24')
    await userEvent.click(page.getByRole('slider', { name: /Current ability/ }))
    await userEvent.keyboard('3')
    await userEvent.click(page.getByRole('slider', { name: /Potential/ }).first())
    await userEvent.keyboard('4{Enter}')
  }

  it('saves the player through the caller and closes', async () => {
    const props = await created()
    await saveIt()
    await vi.waitFor(() => expect(props.create!.onsave).toHaveBeenCalled())
    const [added] = vi.mocked(props.create!.onsave).mock.calls[0]
    expect(added.player.name).toBe('Gabriel Jesus')
    expect(added.positions).toEqual(['AMC'])
    expect(added.player.contract_expiry).toBe('2027-06-30')
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('stays open when the save is refused', async () => {
    const props = await created({ ok: false, reason: 'reloading' })
    await saveIt()
    await vi.waitFor(() => expect(props.create!.onsave).toHaveBeenCalled())
    await expect.element(dialog()).toBeVisible()
  })
})
