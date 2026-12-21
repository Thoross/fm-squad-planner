// The one select's keyboard contract (ADR 0005) in real Chromium.
import { page, userEvent } from 'vite-plus/test/browser'
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import FieldLabel from '#lib/components/ui/field/field-label.svelte'
import type { SelectOption } from '#lib/design-system/select-filter.ts'
import Harness, { type SelectEvents } from './testing/SelectHarness.svelte'

const squad: SelectOption[] = [
  // The harness leads this one with a marker.
  { key: 'p0', label: 'Martin Ødegaard' },
  { key: 'p1', label: 'Gabriel Magalhães', detail: 'CB' },
  { key: 'p2', label: 'Gabriel Martinelli', detail: 'LW' },
  { key: 'p3', label: 'Gabriel Jesus', detail: 'ST' },
  { key: 'p4', label: 'Declan Rice', search: 'DM' },
]

let events: SelectEvents
beforeEach(() => {
  events = { changes: [], created: [], parentEscapes: 0, submits: 0 }
})

const box = () => page.getByRole('combobox', { name: 'Player' })
const value = () => page.getByTestId('value')
const options = () => page.getByRole('option')
const clearButton = () => page.getByRole('button', { name: 'Clear Player' })
const before = () => page.getByRole('textbox', { name: 'Before' })
const after = () => page.getByRole('textbox', { name: 'After' })

/** Render, then reach the select by Tab from the field before it. */
async function focused(props: { value?: string; required?: boolean; withCreate?: boolean } = {}) {
  await render(Harness, { props: { options: squad, events, ...props } })
  await userEvent.click(before())
  await userEvent.tab()
  await expect.element(box()).toHaveFocus()
}

/** The text of the row `aria-activedescendant` points at, if any. */
const highlighted = () => {
  const id = box().element().getAttribute('aria-activedescendant')
  return id === null ? null : document.getElementById(id)?.textContent?.replace(/\s+/g, ' ').trim()
}

const expectHighlighted = (text: string) => expect.poll(highlighted).toContain(text)

describe('disabled', () => {
  it('cannot be focused or cleared', async () => {
    await render(Harness, {
      props: { options: squad, events, value: 'p1', disabled: true },
    })

    await expect.element(box()).toBeDisabled()
    await expect.element(clearButton()).not.toBeInTheDocument()
    await userEvent.click(before())
    await userEvent.tab()
    await expect.element(after()).toHaveFocus()
    expect(events.changes).toEqual([])
  })
})

describe('as an ARIA 1.2 combobox', () => {
  it('keeps its name when its label is hidden, for a select in a list row', async () => {
    await render(Harness, { props: { options: squad, events, hideLabel: true } })

    await expect.element(box()).toBeInTheDocument()
    await expect.element(page.getByText('Player', { exact: true })).toHaveClass('sr-only')
  })

  it('is an input with a list popup, closed until used', async () => {
    await focused()
    await expect.element(box()).toHaveAttribute('aria-autocomplete', 'list')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(box()).not.toHaveAttribute('aria-activedescendant')
    const listbox = page.getByRole('listbox', { includeHidden: true })
    await expect.element(box()).toHaveAttribute('aria-controls', listbox.element().id)
  })

  it('keeps focus in the input while it opens and moves through the rows', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(box()).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await expect.element(box()).toHaveFocus()
    await expectHighlighted('Gabriel Martinelli')
  })

  it('marks the highlighted row selected, and only that one', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await expect.element(options().nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect.element(options().nth(0)).toHaveAttribute('aria-selected', 'false')
  })

  it('shows the picked option’s label, its lead and its detail', async () => {
    await focused({ value: 'p0' })
    await expect.element(box()).toHaveValue('Martin Ødegaard')
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(options().nth(0)).toHaveTextContent('◆ Martin Ødegaard')
    await expect.element(options().nth(1)).toHaveTextContent('Gabriel Magalhães CB')
  })

  it('a second click keeps the typed filter', async () => {
    await focused()
    await userEvent.keyboard('rice')
    await userEvent.click(box())
    await expect.element(box()).toHaveValue('rice')
    await expect.element(options()).toHaveTextContent('Declan Rice')
  })

  it('opens on a click', async () => {
    await render(Harness, { props: { options: squad, events } })
    await userEvent.click(box())
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
  })
})

describe('its label', () => {
  it("has a Field.Label's line height, so a select lines up with the inputs beside it", async () => {
    await render(Harness, { props: { options: squad, events } })
    const field = (await render(FieldLabel, { for: 'x' })).container.querySelector('label')!
    const label = document.querySelector('label[for="player"]')!

    expect(getComputedStyle(label).lineHeight).toBe(getComputedStyle(field).lineHeight)
  })
})

describe('a picked label too long to fit', () => {
  it('ends in an ellipsis, not a hard cut (FE18)', async () => {
    await render(Harness, { props: { options: squad, events } })

    expect(getComputedStyle(document.querySelector('#player')!).textOverflow).toBe('ellipsis')
  })
})

describe('typing', () => {
  it('filters, folding diacritics, and highlights the first match', async () => {
    await focused()
    await userEvent.keyboard('ode')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(options()).toHaveTextContent('◆ Martin Ødegaard')
    await expectHighlighted('Martin Ødegaard')
  })

  it('searches the detail and the search terms, label-prefix matches first', async () => {
    await focused()
    await userEvent.keyboard('dm')
    await expect.element(options()).toHaveTextContent('Declan Rice')
    await userEvent.keyboard('{Backspace}{Backspace}st')
    await expect.element(options()).toHaveTextContent('Gabriel Jesus ST')
  })

  it('says so when nothing matches', async () => {
    await focused()
    await userEvent.keyboard('zzz')
    await expect.element(page.getByText('No matches')).toBeVisible()
    await expect.element(box()).not.toHaveAttribute('aria-activedescendant')
  })

  it('goes back to the opening highlight when the text is erased', async () => {
    await focused({ value: 'p3' })
    await userEvent.keyboard('gab{ArrowDown}')
    await expectHighlighted('Gabriel Martinelli')
    await userEvent.keyboard('{Backspace}{Backspace}{Backspace}')
    await expectHighlighted('Gabriel Jesus')
  })
})

describe('opening', () => {
  it('highlights the current value, so open-then-Tab keeps it', async () => {
    await focused({ value: 'p1' })
    await userEvent.keyboard('{ArrowDown}')
    await expectHighlighted('Gabriel Magalhães')
    await userEvent.tab()
    await expect.element(value()).toHaveTextContent('p1')
    expect(events.changes).toEqual([])
  })

  it('highlights the first option when empty, so open-then-Tab commits it', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}')
    await expectHighlighted('Martin Ødegaard')
    await userEvent.tab()
    await expect.element(value()).toHaveTextContent('p0')
  })

  it('opens with ArrowUp too, on the same highlight', async () => {
    await focused({ value: 'p2' })
    await userEvent.keyboard('{ArrowUp}')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    await expectHighlighted('Gabriel Martinelli')
  })
})

describe('moving and picking', () => {
  it('Up and Down move the highlight and stop at the ends', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}{ArrowUp}')
    await expectHighlighted('Martin Ødegaard')
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}')
    await expectHighlighted('Declan Rice')
  })

  it('Enter picks the highlight, closes, and keeps focus', async () => {
    await focused()
    await userEvent.keyboard('gab{ArrowDown}{Enter}')
    await expect.element(value()).toHaveTextContent('p2')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(box()).toHaveValue('Gabriel Martinelli')
    await expect.element(box()).toHaveFocus()
  })

  it('typing after a pick starts a new filter, not an appended one', async () => {
    await focused()
    await userEvent.keyboard('rice{Enter}jesus')
    await expect.element(options()).toHaveTextContent('Gabriel Jesus ST')
  })

  it('leaves the picked label unhighlighted', async () => {
    await focused()
    await userEvent.keyboard('rice{Enter}')
    const input = box().element() as HTMLInputElement
    await expect.element(box()).toHaveValue('Declan Rice')
    expect(input.selectionEnd! - input.selectionStart!).toBe(0)
  })

  it('opens a closed select on Space, with no filter, and takes Space between words when open', async () => {
    await focused()
    await userEvent.keyboard('rice{Enter} ')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(box()).toHaveValue('')
    await userEvent.keyboard('gabriel jesus')
    await expect.element(options()).toHaveTextContent('Gabriel Jesus ST')
  })

  it.each(['{Control>}a{/Control}', '{Meta>}a{/Meta}', '{Alt>}a{/Alt}'])(
    'leaves a closed select closed for a shortcut, %s',
    async (shortcut) => {
      await focused()
      await userEvent.keyboard('rice{Enter}')
      await userEvent.keyboard(shortcut)
      await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    },
  )

  it('Enter with no match does nothing', async () => {
    await focused({ value: 'p4' })
    await userEvent.keyboard('zzz{Enter}')
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
  })

  it('a click picks a row without taking focus from the input', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.click(page.getByRole('option', { name: 'Declan Rice' }))
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(box()).toHaveFocus()
  })

  it('the pointer moves the highlight', async () => {
    await focused()
    await userEvent.keyboard('{ArrowDown}')
    await userEvent.hover(page.getByRole('option', { name: /Gabriel Jesus/ }))
    await expectHighlighted('Gabriel Jesus')
  })

  it('picking the value it already holds reports no change', async () => {
    await focused({ value: 'p0' })
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(events.changes).toEqual([])
  })
})

describe('while an IME is composing', () => {
  it('leaves the keys to the input method', async () => {
    await focused()
    await userEvent.keyboard('gab')
    box()
      .element()
      .dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    await expect.element(value()).toHaveTextContent('null')
  })
})

describe('Enter never submits the form', () => {
  it('while open', async () => {
    await focused()
    await userEvent.keyboard('rice{Enter}')
    await expect.element(value()).toHaveTextContent('p4')
    expect(events.submits).toBe(0)
  })

  it('while closed', async () => {
    await focused({ value: 'p4' })
    await userEvent.keyboard('{Enter}')
    expect(events.submits).toBe(0)
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
  })
})

describe('Escape', () => {
  it('closes with the value unchanged and is stopped there', async () => {
    await focused({ value: 'p4' })
    await userEvent.keyboard('gab{ArrowDown}{Escape}')
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(box()).toHaveValue('Declan Rice')
    expect(events.parentEscapes).toBe(0)
  })

  it('reaches the parent when the list is closed', async () => {
    await focused()
    await userEvent.keyboard('{Escape}')
    expect(events.parentEscapes).toBe(1)
  })
})

describe('Tab', () => {
  it('commits the highlight and moves on', async () => {
    await focused({ required: true })
    await userEvent.keyboard('rice')
    await userEvent.tab()
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(after()).toHaveFocus()
  })

  it('Shift+Tab commits too, and moves back', async () => {
    await focused()
    await userEvent.keyboard('rice')
    await userEvent.tab({ shift: true })
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(before()).toHaveFocus()
  })

  it('with nothing matching, closes and changes nothing', async () => {
    await focused({ value: 'p1', required: true })
    await userEvent.keyboard('zzz')
    await userEvent.tab()
    await expect.element(value()).toHaveTextContent('p1')
    await expect.element(after()).toHaveFocus()
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
  })

  it('through a closed select opens nothing and changes nothing', async () => {
    await focused()
    await userEvent.tab()
    await expect.element(after()).toHaveFocus()
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(value()).toHaveTextContent('null')
  })
})

describe('blur', () => {
  it('acts as Escape', async () => {
    await focused({ value: 'p4' })
    await userEvent.keyboard('gab')
    await userEvent.click(before())
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
    await expect.element(value()).toHaveTextContent('p4')
    await expect.element(box()).toHaveValue('Declan Rice')
  })
})

describe('clearing', () => {
  it('an optional select with a value has a × in the Tab order', async () => {
    await focused({ value: 'p0' })
    await userEvent.tab()
    await expect.element(clearButton()).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await expect.element(value()).toHaveTextContent('null')
    await expect.element(box()).toHaveFocus()
    await expect.element(clearButton()).not.toBeInTheDocument()
  })

  it('the × is the next stop right after a Tab commit creates it', async () => {
    await focused()
    await userEvent.keyboard('rice')
    await userEvent.tab()
    await expect.element(clearButton()).toHaveFocus()
  })

  it('an empty select has no ×', async () => {
    await focused()
    await expect.element(clearButton()).not.toBeInTheDocument()
  })

  it('a required select has no ×', async () => {
    await focused({ value: 'p0', required: true })
    await expect.element(clearButton()).not.toBeInTheDocument()
  })
})

describe('the Create row', () => {
  it('is the last row, a role="option", when the text is not exactly a label', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Gab')
    await expect.element(options().nth(3)).toHaveTextContent('＋ Create "Gab" as a new player')
    await expect.element(options().nth(3)).toHaveAttribute('id', 'player-create')
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}')
    expect(events.created).toEqual(['Gab'])
    await expect.element(box()).toHaveAttribute('aria-expanded', 'false')
  })

  it('is highlighted, and Enter creates, when nothing matches', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Silas{Enter}')
    expect(events.created).toEqual(['Silas'])
  })

  it('creates on a click', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Silas')
    await userEvent.click(page.getByRole('option', { name: /Create/ }))
    expect(events.created).toEqual(['Silas'])
  })

  it('is not offered for an exact label, whatever the case', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('declan rice')
    await expect.element(options()).toHaveTextContent('Declan Rice')
    await expect.element(page.getByText(/Create/)).not.toBeInTheDocument()
  })

  it('is not offered for an exact label typed with extra spaces', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Declan  Rice')
    await expect.element(options()).toHaveTextContent('Declan Rice')
    await expect.element(page.getByText(/Create/)).not.toBeInTheDocument()
  })

  it('creates with the spaces collapsed', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Silas   Grey{Enter}')
    expect(events.created).toEqual(['Silas Grey'])
  })

  it('is not offered for empty text', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByText(/Create/)).not.toBeInTheDocument()
  })

  it('is never created by Tab', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Silas')
    await userEvent.tab()
    expect(events.created).toEqual([])
    await expect.element(value()).toHaveTextContent('null')
    await expect.element(after()).toHaveFocus()
  })

  it('is absent without the create prop', async () => {
    await focused()
    await userEvent.keyboard('Silas')
    await expect.element(page.getByText(/Create/)).not.toBeInTheDocument()
  })
})

describe('the live region', () => {
  const region = () => document.querySelector('[aria-live="polite"]')

  it('announces the filtered count after a pause', async () => {
    await focused()
    expect(region()?.getAttribute('aria-atomic')).toBe('true')
    await userEvent.keyboard('gab')
    expect(region()?.textContent).toBe('')
    await expect.poll(() => region()?.textContent).toBe('3 results')
    await userEvent.keyboard('riel j')
    await expect.poll(() => region()?.textContent).toBe('1 result')
  })

  it('adds the Create row when it is present', async () => {
    await focused({ withCreate: true })
    await userEvent.keyboard('Gab')
    await expect
      .poll(() => region()?.textContent)
      .toBe('3 results. Create "Gab" as a new player is available, last in the list')
  })

  it('falls silent once closed', async () => {
    await focused()
    await userEvent.keyboard('gab')
    await expect.poll(() => region()?.textContent).toBe('3 results')
    await userEvent.keyboard('{Escape}')
    await expect.poll(() => region()?.textContent).toBe('')
  })
})

describe('a disabled option', () => {
  const withTaken: SelectOption[] = [
    { key: 'dm', label: 'DM' },
    { key: 'mcl', label: 'MCL', detail: 'taken by AMC', disabled: true },
    { key: 'mcr', label: 'MCR' },
  ]

  async function openOn(value: string | null = null) {
    await render(Harness, { props: { options: withTaken, events, value } })
    await userEvent.click(before())
    await userEvent.tab()
    await userEvent.keyboard('{ArrowDown}')
  }

  it('is shown greyed and marked disabled', async () => {
    await openOn()
    const taken = page.getByRole('option', { name: /MCL/ })
    await expect.element(taken).toHaveAttribute('aria-disabled', 'true')
    await expect.element(taken).toHaveTextContent('MCL taken by AMC')
  })

  it('is never picked by Enter, a click or Tab', async () => {
    await openOn('dm')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect.element(box()).toHaveAttribute('aria-expanded', 'true')
    // A user's click is not refused: only the select can refuse it.
    await userEvent.click(page.getByRole('option', { name: /MCL/ }), { force: true })
    await userEvent.keyboard('{Tab}')
    expect(events.changes).toEqual([])
    await expect.element(value()).toHaveTextContent('dm')
  })
})
