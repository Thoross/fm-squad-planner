// The squad list beside the chart (ADR 0007 §§1, 4), in real Chromium.
import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import SquadList from '#lib/depth-chart/SquadList.svelte'
import { registration } from '#lib/registration/registration.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Kai Havertz', ['AMC']],
  ['Jakub Kiwior', ['DC']],
  ['Bukayo Saka', ['AMR']],
])
const { formationId, at, idOf } = squad
const save = slotted(squad.save, at('AMC').id, [idOf('Kai Havertz')])

const focused = () => document.activeElement?.getAttribute('aria-label')
const option = (name: string) => page.getByRole('option', { name, exact: true })

async function renderList(over = save) {
  const props = { save: over, formationId, onopen: vi.fn() }
  const screen = await render(SquadList, props)
  return { ...props, screen }
}

describe('the squad list', () => {
  it('is a listbox grouped Not in this formation, then In the chart, each row named by seat', async () => {
    await renderList()
    await expect.element(page.getByRole('listbox', { name: 'Squad' })).toBeVisible()
    const groups = [...document.querySelectorAll('[role="group"]')].map((g) => ({
      name: document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent!.trim(),
      rows: [...g.querySelectorAll('[role="option"]')].map((o) => o.getAttribute('aria-label')),
    }))
    expect(groups).toEqual([
      {
        name: 'Not in this formation',
        rows: ['Jakub Kiwior, unassigned', 'Bukayo Saka, unassigned'],
      },
      { name: 'In the chart', rows: ['Kai Havertz, AMC #1'] },
    ])
  })

  it('is one Tab stop, moved through with ↑/↓, Home and End across both groups', async () => {
    await renderList()
    expect(document.querySelectorAll('[role="option"][tabindex="0"]')).toHaveLength(1)
    ;(option('Jakub Kiwior, unassigned').element() as HTMLElement).focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    expect(focused()).toBe('Kai Havertz, AMC #1')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('Kai Havertz, AMC #1')
    await userEvent.keyboard('{Home}')
    expect(focused()).toBe('Jakub Kiwior, unassigned')
    await userEvent.keyboard('{ArrowUp}')
    expect(focused()).toBe('Jakub Kiwior, unassigned')
    await userEvent.keyboard('{End}{x}')
    expect(focused()).toBe('Kai Havertz, AMC #1')
    await expect.element(option('Kai Havertz, AMC #1')).toHaveAttribute('aria-selected', 'true')
  })

  it('opens Place <name> at… on Enter or a click', async () => {
    const props = await renderList()
    ;(option('Bukayo Saka, unassigned').element() as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    expect(props.onopen).toHaveBeenLastCalledWith(idOf('Bukayo Saka'))
    await userEvent.click(option('Kai Havertz, AMC #1'))
    expect(props.onopen).toHaveBeenLastCalledWith(idOf('Kai Havertz'))
  })

  it('leaves out a group with nobody in it, and says when the squad is empty', async () => {
    const { screen } = await renderList(squad.save)
    await expect.element(page.getByText('Not in this formation')).toBeVisible()
    expect(document.querySelectorAll('[role="group"]')).toHaveLength(1)
    screen.unmount()
    await renderList({ ...save, players: [], player_positions: [], depth_slots: [] })
    await expect.element(page.getByText('The squad is empty.')).toBeVisible()
  })

  it('makes each row a drag source and the list the drop target for taking out', async () => {
    await renderList()
    const row = option('Kai Havertz, AMC #1')
    expect((row.element() as HTMLElement).dataset.drag).toBe(`player:${idOf('Kai Havertz')}`)
    const list = page.getByRole('listbox', { name: 'Squad' }).element() as HTMLElement
    expect(list.dataset.drop).toBe('squad')
    const grip = row.getByTestId('grip').element()
    expect(getComputedStyle(row.element()).cursor).toBe('grab')
    expect(getComputedStyle(grip).opacity).toBe('0')
    await userEvent.hover(row)
    await vi.waitFor(() => expect(getComputedStyle(grip).opacity).toBe('1'))
  })
})

describe('registration tags in the squad list', () => {
  const tagged = chartSave([
    ['Kai Havertz', ['AMC'], { counts_as_foreign: true }],
    ['Bukayo Saka', ['AMR'], { counts_as_foreign: null }],
  ])
  const counted = registration(tagged.save.players, tagged.save.seasons[0]!)

  it('shows each row’s tags, read-only, and reads their meanings in the row’s name', async () => {
    await render(SquadList, {
      save: tagged.save,
      formationId: tagged.formationId,
      registration: counted,
      onopen: vi.fn(),
    })

    const saka = page.getByRole('option', { name: /^Bukayo Saka/ })
    await expect.element(saka).toHaveAccessibleName(/registered, and foreign status is unknown$/)
    await expect
      .element(saka.getByRole('img', { name: 'Registered, and foreign status is unknown' }))
      .toHaveAttribute('title', 'Registered, and foreign status is unknown')
    const havertz = page.getByRole('option', { name: /^Kai Havertz/ })
    await expect.element(havertz).toHaveAccessibleName(/registered and counts as foreign$/)
    await expect.element(havertz.getByRole('img')).toHaveTextContent('F')
    expect(page.getByRole('combobox').query()).toBeNull()
  })

  it('shows no tags without a registration to read', async () => {
    await renderList()

    await expect.element(page.getByRole('listbox')).toBeVisible()
    expect(page.getByRole('img').query()).toBeNull()
  })
})
