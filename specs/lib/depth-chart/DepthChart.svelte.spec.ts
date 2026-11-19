// The depth chart grid's keyboard contract (ADR 0007 §1), in real Chromium.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import DepthChart from '#lib/depth-chart/DepthChart.svelte'
import { registration } from '#lib/registration/registration.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['David Raya', ['GK']],
  ['Kai Havertz', ['AMC'], { current_ability_stars: 4 }],
  ['Ethan Nwaneri', ['AMR']],
])
const { formationId, at, idOf } = squad
const GK = at('GK').id
const AMC = at('AMC').id
const save = slotted(slotted(squad.save, GK, [idOf('David Raya')]), AMC, [
  idOf('Kai Havertz'),
  idOf('Ethan Nwaneri'),
])

function renderChart() {
  const props = { save, formationId, onopen: vi.fn(), onreorder: vi.fn(), onremove: vi.fn() }
  render(DepthChart, props)
  return props
}

const cell = (name: string) => page.getByRole('gridcell', { name, exact: true })
const focused = () => document.activeElement?.getAttribute('aria-label')

/** Put focus on a cell without clicking it, which would open its picker. */
function onCell(name: string) {
  ;(cell(name).element() as HTMLElement).focus()
}

describe('the depth chart grid', () => {
  it('is one Tab stop, a grid of positions by ranks', async () => {
    renderChart()
    await expect.element(page.getByRole('grid', { name: 'Depth chart' })).toBeVisible()
    expect(document.querySelectorAll('[role="gridcell"][tabindex="0"]')).toHaveLength(1)
    const before = document.createElement('button')
    before.textContent = 'Before'
    document.body.prepend(before)
    before.focus()
    await userEvent.tab()
    expect(focused()).toBe('GK #1, David Raya, 3 first team')
    before.remove()
    await userEvent.tab()
    expect(document.activeElement?.closest('[role="grid"]')).toBeNull()
  })

  it('names each cell by slot, player and ability, or as empty', async () => {
    renderChart()
    await expect.element(cell('AMC #1, Kai Havertz, 4 first team')).toBeVisible()
    await expect.element(cell('GK #2, empty')).toBeVisible()
    const shown = cell('AMC #2, Ethan Nwaneri, 3 first team, out of position').element().textContent
    expect(shown.replace(/\s+/g, ' ')).toContain('3 FT · out of position')
  })

  it('moves by position on ↑/↓ and by rank on ←/→, Home and End', async () => {
    renderChart()
    onCell('GK #1, David Raya, 3 first team')
    await userEvent.keyboard('{ArrowDown}')
    expect(focused()).toBe('DL #1, empty')
    await userEvent.keyboard('{ArrowRight}')
    expect(focused()).toBe('DL #2, empty')
    await userEvent.keyboard('{Home}')
    expect(focused()).toBe('DL #1, empty')
    await userEvent.keyboard('{End}')
    expect(focused()).toBe('DL #2, empty')
    await userEvent.keyboard('{ArrowUp}')
    expect(focused()).toBe('GK #2, empty')
    await userEvent.keyboard('{a}')
    expect(focused()).toBe('GK #2, empty')
    expect(document.querySelectorAll('[role="gridcell"][tabindex="0"]')).toHaveLength(1)
  })

  it('opens the slot’s picker on Enter or a click', async () => {
    const props = renderChart()
    onCell('AMC #2, Ethan Nwaneri, 3 first team, out of position')
    await userEvent.keyboard('{Enter}')
    expect(props.onopen).toHaveBeenLastCalledWith(AMC, 2)
    await userEvent.click(cell('GK #2, empty'))
    expect(props.onopen).toHaveBeenLastCalledWith(GK, 2)
    expect(focused()).toBe('GK #2, empty')
  })

  it('reorders a player on Alt+←/→, the cursor following them', async () => {
    const props = renderChart()
    onCell('AMC #2, Ethan Nwaneri, 3 first team, out of position')
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}')
    expect(props.onreorder).toHaveBeenLastCalledWith(AMC, idOf('Ethan Nwaneri'), -1)
    expect(focused()).toBe('AMC #1, Kai Havertz, 4 first team')
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(props.onreorder).toHaveBeenLastCalledWith(AMC, idOf('Kai Havertz'), 1)
  })

  it('moves nobody, and keeps the cursor, on Alt+→ past the last filled slot', async () => {
    const props = renderChart()
    onCell('GK #1, David Raya, 3 first team')
    await userEvent.keyboard('{Alt>}{ArrowRight}{/Alt}')
    expect(props.onreorder).not.toHaveBeenCalled()
    expect(focused()).toBe('GK #1, David Raya, 3 first team')
  })

  it('takes a player out on Delete or Backspace', async () => {
    const props = renderChart()
    onCell('AMC #1, Kai Havertz, 4 first team')
    await userEvent.keyboard('{Delete}')
    expect(props.onremove).toHaveBeenLastCalledWith(AMC, idOf('Kai Havertz'))
    await userEvent.keyboard('{Backspace}')
    expect(props.onremove).toHaveBeenCalledTimes(2)
  })

  it('does nothing on Alt+arrows, Delete or Backspace over an empty slot', async () => {
    const props = renderChart()
    onCell('GK #2, empty')
    await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}{Delete}{Backspace}')
    expect(props.onreorder).not.toHaveBeenCalled()
    expect(props.onremove).not.toHaveBeenCalled()
    expect(focused()).toBe('GK #2, empty')
  })

  it('makes every slot a drop target and every filled one a drag source', async () => {
    renderChart()
    const filled = cell('AMC #1, Kai Havertz, 4 first team').element() as HTMLElement
    const empty = cell('GK #2, empty').element() as HTMLElement
    expect(filled.dataset.drag).toBe(`slot:${AMC}:${idOf('Kai Havertz')}`)
    expect(filled.dataset.drop).toBe(`slot:${AMC}:1`)
    expect(empty.dataset.drag).toBeUndefined()
    expect(empty.dataset.drop).toBe(`slot:${GK}:2`)
  })

  it('shows a grab cursor and a grip on a filled slot under the pointer', async () => {
    renderChart()
    const filled = cell('AMC #1, Kai Havertz, 4 first team')
    const grip = filled.getByTestId('grip').element()
    expect(getComputedStyle(filled.element()).cursor).toBe('grab')
    expect(getComputedStyle(cell('GK #2, empty').element()).cursor).toBe('pointer')
    expect(getComputedStyle(grip).opacity).toBe('0')
    await userEvent.hover(filled)
    await vi.waitFor(() => expect(getComputedStyle(grip).opacity).toBe('1'))
    expect(cell('GK #2, empty').getByTestId('grip').elements()).toHaveLength(0)
  })

  it('has no control that deletes a player', async () => {
    renderChart()
    await expect.element(page.getByRole('grid')).toBeVisible()
    expect(document.querySelectorAll('button')).toHaveLength(0)
  })
})

describe('registration tags in the grid', () => {
  // Raya is foreign, Havertz an exempt under-21, Nwaneri unknown in both age
  // and foreign status, under a season whose under-21s don't count.
  const tagged = chartSave([
    ['David Raya', ['GK'], { age: 30, counts_as_foreign: true }],
    ['Kai Havertz', ['AMC'], { age: 19, counts_as_foreign: true, current_ability_stars: 4 }],
    ['Ethan Nwaneri', ['AMR'], { age: null, counts_as_foreign: null }],
  ])
  const filled = slotted(
    slotted(tagged.save, tagged.at('GK').id, [tagged.idOf('David Raya')]),
    tagged.at('AMC').id,
    [tagged.idOf('Kai Havertz'), tagged.idOf('Ethan Nwaneri')],
  )
  const season = { ...filled.seasons[0]!, counts_u21: false }
  const counted = registration(filled.players, season)

  function renderTagged() {
    render(DepthChart, {
      save: filled,
      formationId: tagged.formationId,
      registration: counted,
      onopen: vi.fn(),
      onreorder: vi.fn(),
      onremove: vi.fn(),
    })
  }

  it('shows each player’s tags in their slot, titled by their meaning', async () => {
    renderTagged()

    const raya = page.getByRole('gridcell', { name: /^GK #1, David Raya/ })
    await expect
      .element(raya.getByRole('img', { name: 'Registered and counts as foreign' }))
      .toHaveAttribute('title', 'Registered and counts as foreign')
    const havertz = page.getByRole('gridcell', { name: /^AMC #1, Kai Havertz/ })
    await expect
      .element(havertz.getByRole('img', { name: 'Exempt: under 21' }))
      .toHaveTextContent('U21')
    expect(havertz.getByRole('img', { name: /foreign/ }).query()).toBeNull()
    const nwaneri = page.getByRole('gridcell', { name: /^AMC #2, Ethan Nwaneri/ })
    await expect
      .element(nwaneri.getByRole('img', { name: /foreign status is unknown/ }))
      .toHaveTextContent('F?')
    await expect
      .element(nwaneri.getByRole('img', { name: /age is unknown/ }))
      .toHaveTextContent('age?')
  })

  it('reads the tags’ meanings as part of the slot’s name', async () => {
    renderTagged()

    await expect
      .element(page.getByRole('gridcell', { name: /^GK #1, David Raya/ }))
      .toHaveAccessibleName('GK #1, David Raya, 3 first team, registered and counts as foreign')
  })

  it('keeps the tags read-only, so the chart stays one Tab stop', async () => {
    renderTagged()

    const grid = page.getByRole('grid', { name: 'Depth chart' })
    await expect.element(grid).toBeVisible()
    expect(grid.getByRole('combobox').query()).toBeNull()
    expect(grid.element().querySelectorAll('[tabindex="0"]')).toHaveLength(1)
    for (const tag of grid.getByRole('img').elements()) {
      expect(tag.hasAttribute('tabindex')).toBe(false)
    }
  })

  it('shows no tags without a registration to read', async () => {
    renderChart()

    await expect.element(page.getByRole('grid')).toBeVisible()
    expect(page.getByRole('img').query()).toBeNull()
  })
})
