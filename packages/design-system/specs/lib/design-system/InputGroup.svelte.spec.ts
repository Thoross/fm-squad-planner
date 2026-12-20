// An input group is the Input with a text addon inside its box, such as a
// money field's `£` or `p/w`. The addon only labels the figure: it is no part
// of the value or the field's name, and the box takes the input's states.
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Harness from './testing/InputGroupHarness.svelte'

const input = () => page.getByRole('spinbutton', { name: 'Wage per week' })
const box = () => document.querySelector<HTMLElement>('[data-slot="input-group"]')!
const addons = () => [...box().querySelectorAll<HTMLElement>('[data-slot="input-group-addon"]')]
/** The addons left to right, as they are drawn. */
const drawn = () =>
  addons()
    .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
    .map((addon) => addon.textContent)

const colourOf = (cssVar: string) => {
  const probe = document.createElement('div')
  probe.style.color = `var(${cssVar})`
  document.body.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  return colour
}

const wage = { 'aria-label': 'Wage per week', type: 'number' as const, value: 18500 }

afterEach(() => page.viewport(1280, 720))

describe('an input group', () => {
  it('draws its addons either side of the value, keeping the field its own name', async () => {
    await render(Harness, { ...wage, leading: '£', trailing: 'p/w' })

    await expect.element(input()).toHaveValue(18500)
    await expect.element(input()).toHaveAccessibleName('Wage per week')
    expect(drawn()).toEqual(['£', 'p/w'])
    const value = input().element().getBoundingClientRect()
    expect(addons()[0]!.getBoundingClientRect().right).toBeLessThanOrEqual(value.left)
    expect(addons()[1]!.getBoundingClientRect().left).toBeGreaterThanOrEqual(value.right)
  })

  it('leaves the addon out of the value as the user types', async () => {
    await render(Harness, { ...wage, value: null, leading: '£' })

    await userEvent.type(input(), '9500')

    await expect.element(input()).toHaveValue(9500)
  })

  it('focuses the input when the addon is clicked', async () => {
    await render(Harness, { ...wage, leading: '£' })

    await userEvent.click(addons()[0]!)

    await expect.element(input()).toHaveFocus()
  })

  it('draws the focus ring and the invalid border on the box, not the input', async () => {
    await render(Harness, { ...wage, leading: '£', 'aria-invalid': true })

    expect(getComputedStyle(box()).borderColor).toBe(colourOf('--color-destructive'))
    await userEvent.click(input())
    expect(getComputedStyle(box()).boxShadow).not.toBe('none')
    expect(getComputedStyle(input().element()).borderWidth).toBe('0px')
    expect(getComputedStyle(input().element()).boxShadow).not.toMatch(/[1-9][\d.]*px/)
  })

  it('dims the whole box when disabled', async () => {
    await render(Harness, { ...wage, leading: '£', disabled: true })

    await expect.element(input()).toBeDisabled()
    expect(getComputedStyle(box()).opacity).toBe('0.5')
  })

  it('is the Input’s height: 32px on desktop and 44px on a phone', async () => {
    await render(Harness, { ...wage, leading: '£' })
    expect(box().getBoundingClientRect().height).toBe(32)

    await page.viewport(390, 800)
    expect(box().getBoundingClientRect().height).toBe(44)
    expect(input().element().getBoundingClientRect().height).toBeLessThanOrEqual(44)
  })
})
