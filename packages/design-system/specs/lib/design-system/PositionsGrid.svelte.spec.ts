import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import '../../../src/styles.css'
import { TYPEAHEAD_WINDOW_MS } from '#lib/positions/pitch.ts'
import PositionsGrid from '#lib/design-system/PositionsGrid.svelte'
import PositionsInForm from './testing/PositionsInForm.svelte'

const grid = () => page.getByRole('grid', { name: 'Positions' })
const cell = (code: string) => page.getByRole('gridcell', { name: new RegExp(`^${code},`) })
const value = () => page.getByTestId('value')

/** Render the grid and Tab into it from the button before it. */
async function entered(
  props: {
    value?: SlotCode[]
    compact?: boolean
    variant?: 'slot-codes' | 'base-positions'
    onsubmit?: () => void
    onescape?: () => void
  } = {},
) {
  const screen = await render(PositionsInForm, props)
  await userEvent.click(page.getByRole('button', { name: 'Before' }))
  await userEvent.tab()
  return screen
}

const expectValue = (codes: string) => expect.element(value()).toHaveTextContent(codes)

afterEach(() => vi.useRealTimers())

describe('as an ARIA grid', () => {
  it('is a multiselectable grid named by its label', async () => {
    await render(PositionsInForm, {})
    await expect.element(grid()).toHaveAttribute('aria-multiselectable', 'true')
  })

  it('names each cell by its code and position group', async () => {
    await render(PositionsInForm, {})
    await expect.element(page.getByRole('gridcell', { name: 'DCR, Centre-Back' })).toBeVisible()
    await expect
      .element(page.getByRole('gridcell', { name: 'DM, Defensive Midfield' }))
      .toBeVisible()
    await expect.element(page.getByRole('gridcell', { name: 'ST, Striker' })).toBeVisible()
  })

  it('lays out the 24 slot codes, attack at the top', async () => {
    await render(PositionsInForm, {})
    const rows = [...document.querySelectorAll('[role="row"]')].map((row) =>
      [...row.querySelectorAll('[role="gridcell"]:not([aria-hidden])')].map((c) =>
        c.textContent?.trim(),
      ),
    )
    expect(rows).toEqual([
      ['STL', 'ST', 'STR'],
      ['AML', 'AMCL', 'AMC', 'AMCR', 'AMR'],
      ['ML', 'MCL', 'MC', 'MCR', 'MR'],
      ['WBL', 'DML', 'DM', 'DMR', 'WBR'],
      ['DL', 'DCL', 'DC', 'DCR', 'DR'],
      ['GK'],
    ])
  })

  it('starts with the empty set when given no value', async () => {
    await render(PositionsGrid, { label: 'Positions' })
    expect(document.querySelectorAll('[aria-selected="true"]')).toHaveLength(0)
    await expect.element(cell('GK')).toHaveAttribute('tabindex', '0')
  })

  it('marks the codes in the set with aria-selected', async () => {
    await render(PositionsInForm, { value: ['DC', 'DR'] })
    await expect.element(cell('DC')).toHaveAttribute('aria-selected', 'true')
    await expect.element(cell('DR')).toHaveAttribute('aria-selected', 'true')
    await expect.element(cell('DL')).toHaveAttribute('aria-selected', 'false')
  })

  it('is one Tab stop between the controls around it', async () => {
    await entered({ value: ['MC'] })
    await userEvent.tab()
    await expect.element(page.getByRole('button', { name: 'After' })).toHaveFocus()
    await userEvent.tab({ shift: true })
    await expect.element(cell('MC')).toHaveFocus()
    expect(document.querySelectorAll('[role="gridcell"][tabindex="0"]')).toHaveLength(1)
  })
})

describe('on entry', () => {
  it('puts the cursor on the first chosen code', async () => {
    await entered({ value: ['AMC', 'DCR'] })
    await expect.element(cell('DCR')).toHaveFocus()
  })

  it('puts the cursor on GK when nothing is chosen', async () => {
    await entered()
    await expect.element(cell('GK')).toHaveFocus()
  })

  it('returns to the first chosen code after focus has left', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('{ArrowUp}{ArrowUp}')
    await expect.element(cell('MC')).toHaveFocus()
    await userEvent.tab()
    await userEvent.tab({ shift: true })
    await expect.element(cell('DC')).toHaveFocus()
  })

  it('takes focus from a caller, onto the cursor', async () => {
    await render(PositionsInForm, { value: ['WBL'] })
    await userEvent.click(page.getByRole('button', { name: 'Focus the grid' }))
    await expect.element(cell('WBL')).toHaveFocus()
  })
})

describe('the arrows', () => {
  it.each([
    ['{ArrowUp}', 'DM'],
    ['{ArrowDown}', 'GK'],
    ['{ArrowLeft}', 'DCL'],
    ['{ArrowRight}', 'DCR'],
    ['{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}', 'ST'],
    ['{ArrowRight}{ArrowRight}{ArrowRight}', 'DR'],
  ])('%s from DC moves to %s', async (keys, code) => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard(keys)
    await expect.element(cell(code)).toHaveFocus()
  })

  it('skips the gap beside the strikers and stops at the edge', async () => {
    await entered({ value: ['STL'] })
    await userEvent.keyboard('{ArrowLeft}')
    await expect.element(cell('STL')).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(cell('STL')).toHaveFocus()
  })

  it('lands on the nearest cell when ↑/↓ meets a gap', async () => {
    await entered({ value: ['AML'] })
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(cell('STL')).toHaveFocus()
  })

  it('moves the one Tab stop with the cursor', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('{ArrowRight}')
    await expect.element(cell('DCR')).toHaveAttribute('tabindex', '0')
    await expect.element(cell('DC')).toHaveAttribute('tabindex', '-1')
  })

  it('does not change the set', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('{ArrowRight}{ArrowUp}')
    await expectValue('DC')
  })
})

describe('Space', () => {
  it('toggles the code under the cursor on', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('{ArrowRight} ')
    await expectValue('DC DCR')
    await expect.element(cell('DCR')).toHaveAttribute('aria-selected', 'true')
  })

  it('toggles it off again', async () => {
    await entered({ value: ['DC', 'DR'] })
    await userEvent.keyboard(' ')
    await expectValue('DR')
  })

  it('may remove the last position, exposing the empty set', async () => {
    await entered({ value: ['GK'] })
    await userEvent.keyboard(' ')
    await expect.poll(() => value().element().textContent).toBe('')
    await expect.element(cell('GK')).toHaveAttribute('aria-selected', 'false')
    await expect.element(cell('GK')).toHaveFocus()
  })
})

describe('Shift+Space', () => {
  it("turns the whole group on when it isn't all on", async () => {
    await entered({ value: ['DCR'] })
    await userEvent.keyboard('{Shift>} {/Shift}')
    await expectValue('DC DCR DCL')
  })

  it('turns the whole group off when it is all on', async () => {
    await entered({ value: ['DC', 'DCR', 'DCL', 'DR'] })
    await userEvent.keyboard('{Shift>} {/Shift}')
    await expectValue('DR')
  })
})

describe('type-ahead', () => {
  it('jumps to the exact code typed within the window', async () => {
    await entered()
    await userEvent.keyboard('amr')
    await expect.element(cell('AMR')).toHaveFocus()
  })

  it('jumps to the first code starting with what was typed', async () => {
    await entered()
    await userEvent.keyboard('d')
    await expect.element(cell('DC')).toHaveFocus()
  })

  it('starts again after the window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await entered()
    await userEvent.keyboard('d')
    vi.advanceTimersByTime(TYPEAHEAD_WINDOW_MS)
    await userEvent.keyboard('m')
    await expect.element(cell('MC')).toHaveFocus()
  })

  it('stays put when no code starts with it', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('x')
    await expect.element(cell('DC')).toHaveFocus()
  })

  it('leaves a modified letter to the browser', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('{Control>}a{/Control}')
    await expect.element(cell('DC')).toHaveFocus()
  })

  it('does not change the set', async () => {
    await entered({ value: ['DC'] })
    await userEvent.keyboard('gk')
    await expectValue('DC')
  })
})

describe('Enter and Esc are not the grid’s', () => {
  it('Enter submits the surrounding form', async () => {
    const onsubmit = vi.fn()
    await entered({ value: ['DC'], onsubmit })
    await userEvent.keyboard('{Enter}')
    expect(onsubmit).toHaveBeenCalledOnce()
    await expectValue('DC')
  })

  it('Esc propagates past the grid', async () => {
    const onescape = vi.fn()
    await entered({ value: ['DC'], onescape })
    await userEvent.keyboard('{Escape}')
    expect(onescape).toHaveBeenCalledOnce()
    await expectValue('DC')
  })
})

describe('the pointer', () => {
  it('toggles a code with a click and moves the cursor there', async () => {
    await render(PositionsInForm, { value: ['DC'] })
    await userEvent.click(cell('MC'))
    await expectValue('DC MC')
    await expect.element(cell('MC')).toHaveFocus()
    await userEvent.click(cell('DC'))
    await expectValue('MC')
  })

  it('takes the whole group with Shift+click', async () => {
    await render(PositionsInForm, {})
    await userEvent.click(cell('AMCL'), { modifiers: ['Shift'] })
    await expectValue('AMC AMCR AMCL')
  })
})

describe('the sizes', () => {
  it('shows a visible label and a muted line teaching the keys at full size', async () => {
    await render(PositionsInForm, {})
    await expect.element(page.getByText('Positions', { exact: true })).toBeVisible()
    await expect.element(grid()).toHaveAccessibleDescription(/Space toggles/)
  })

  it('is compact without the label or the line, still named', async () => {
    await render(PositionsInForm, { compact: true })
    await expect.element(grid()).toBeVisible()
    expect(page.getByText(/Space toggles/).query()).toBeNull()
    const full = await render(PositionsInForm, {})
    const [compactGrid, fullGrid] = page.getByRole('grid').elements()
    expect(compactGrid.getBoundingClientRect().width).toBeLessThan(
      fullGrid.getBoundingClientRect().width,
    )
    full.unmount()
  })
})

describe('the base variant', () => {
  it("shows only the 14 base positions, for a player's own positions", async () => {
    await entered({ variant: 'base-positions' })
    expect(page.getByRole('gridcell', { name: /,/ }).elements()).toHaveLength(14)
    expect(cell('DCL').query()).toBeNull()
    expect(cell('STR').query()).toBeNull()
  })

  it('moves past the gaps where the side slots were, and picks by key and click', async () => {
    await entered({ variant: 'base-positions' })
    await expect.element(cell('GK')).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{ArrowLeft}')
    await expect.element(cell('DL')).toHaveFocus()
    await userEvent.keyboard('{ArrowRight}{Shift>} {/Shift}')
    await expect.element(cell('DC')).toHaveFocus()
    await expectValue('DC')
    await userEvent.keyboard('st ')
    await expectValue('DC ST')
    await userEvent.click(cell('MC'))
    await expectValue('DC MC ST')
  })
})
