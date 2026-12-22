// Phone-size controls: below 640px (`sm`) every control grows to a 44px tap
// target, as Figma's `· Phone` components are drawn. The controls size
// themselves with a breakpoint, so no caller passes a size (conventions.md).
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createRawSnippet } from 'svelte'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import { Button } from '#lib/components/ui/button/index.ts'
import { Input } from '#lib/components/ui/input/index.ts'
import LimitField from '#lib/design-system/LimitField.svelte'
import DatePickerHarness from './testing/DatePickerHarness.svelte'
import DropdownMenuHarness from './testing/DropdownMenuHarness.svelte'
import NationSelectHarness from './testing/NationSelectHarness.svelte'
import PositionsInForm from './testing/PositionsInForm.svelte'
import RatingsInForm from './testing/RatingsInForm.svelte'
import SelectHarness from './testing/SelectHarness.svelte'

const PHONE = 390
const DESKTOP = 1280

afterEach(() => page.viewport(DESKTOP, 720))

const label = (text: string) => createRawSnippet(() => ({ render: () => `<span>${text}</span>` }))
const height = (element: Element) => element.getBoundingClientRect().height
const width = (element: Element) => element.getBoundingClientRect().width

/** Render every control in the list, on a screen `width` wide. */
async function renderAll(screen: number) {
  await page.viewport(screen, 800)
  await render(Button, { children: label('Save player') })
  await render(Button, { size: 'sm', children: label('Rename…') })
  await render(Button, { size: 'icon-sm', 'aria-label': 'Remove', children: label('×') })
  await render(Input, { 'aria-label': 'Name' })
  await render(SelectHarness, {
    props: {
      options: [{ key: 'p0', label: 'Marcus Hale' }],
      events: { changes: [], created: [], parentEscapes: 0, submits: 0 },
    },
  })
  await render(NationSelectHarness)
  await render(DatePickerHarness)
  await render(LimitField, { id: 'squad', label: 'Squad maximum' })
}

const controls = () => [
  ...page.getByRole('button', { name: /^(Save player|Rename…|Remove|When)$/ }).elements(),
  page.getByRole('textbox', { name: 'Name' }).element(),
  ...document.querySelectorAll('[data-slot="select"] > div.rounded-lg'),
  page.getByRole('spinbutton', { name: 'Squad maximum' }).element(),
]

/** Open the menu, and return the height of each kind of item, by its text. */
async function menuItemHeights(screen: number) {
  await page.viewport(screen, 800)
  await render(DropdownMenuHarness)
  await userEvent.click(page.getByRole('button', { name: 'Menu' }))
  await userEvent.click(page.getByRole('menuitem', { name: 'Submenu' }))
  await expect.element(page.getByRole('menuitem', { name: 'Inside' })).toBeVisible()
  return Object.fromEntries(
    [...document.querySelectorAll('[role^="menuitem"]')].map((item) => [
      item.textContent.trim(),
      height(item),
    ]),
  )
}

describe('controls on a phone', () => {
  it('are 44px tall: buttons, inputs, selects, the date picker and limit fields', async () => {
    await renderAll(PHONE)

    const all = controls()
    expect(all).toHaveLength(8)
    for (const control of all) {
      expect(height(control), control.outerHTML.slice(0, 80)).toBe(44)
    }
  })

  it('give an icon button and the select clear × a 44px square', async () => {
    await page.viewport(PHONE, 800)
    await render(SelectHarness, {
      props: {
        options: [{ key: 'p0', label: 'Marcus Hale' }],
        value: 'p0',
        events: { changes: [], created: [], parentEscapes: 0, submits: 0 },
      },
    })
    await render(Button, { size: 'icon-xs', 'aria-label': 'Close', children: label('×') })

    for (const name of ['Clear Player', 'Close']) {
      const button = page.getByRole('button', { name }).element()
      expect([width(button), height(button)]).toEqual([44, 44])
    }
  })

  it("give the date picker's calendar 44px days, within the screen", async () => {
    await page.viewport(PHONE, 800)
    await render(DatePickerHarness)
    await userEvent.click(page.getByRole('button', { name: 'When' }))

    const day = document.querySelector('[data-bits-day]')!
    expect([width(day), height(day)]).toEqual([44, 44])
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE)
  })

  it('give every kind of menu item a 44px height', async () => {
    expect(await menuItemHeights(PHONE)).toEqual({
      Item: 44,
      Checkbox: 44,
      Radio: 44,
      Submenu: 44,
      Inside: 44,
    })
  })

  it('scroll a menu taller than the screen, within the screen', async () => {
    await page.viewport(320, 400)
    await render(DropdownMenuHarness, { extra: 12 })
    await userEvent.click(page.getByRole('button', { name: 'Menu' }))

    const menu = document.querySelector('[data-slot="dropdown-menu-content"]')!
    const { left, right, top, bottom } = menu.getBoundingClientRect()
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(320)
    expect(bottom).toBeLessThanOrEqual(400)
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight)
    expect(getComputedStyle(menu).overflowY).toBe('auto')
  })

  it('give the positions grid cells 44px tall and at least 44 wide, within the screen', async () => {
    await page.viewport(PHONE, 800)
    await render(PositionsInForm)

    const cell = document.querySelector('.cell[data-code="ST"]')!
    expect(height(cell)).toBe(44)
    expect(width(cell)).toBeGreaterThanOrEqual(44)
    expect(width(cell)).toBeLessThanOrEqual(72)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(PHONE)

    await page.viewport(320, 800)
    expect(width(cell)).toBeGreaterThanOrEqual(44)
    expect(width(cell)).toBeLessThan(72)
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(320)
  })

  it('lay the base positions out in three columns of 72 by 44, 8px apart, as Figma does', async () => {
    await page.viewport(PHONE, 800)
    await render(PositionsInForm, { variant: 'base-positions' })

    const row = (code: string) => document.querySelector(`.cell[data-code="${code}"]`)!
    const [dl, dc, dr] = ['DL', 'DC', 'DR'].map((code) => row(code).getBoundingClientRect())
    expect([dl.width, dl.height]).toEqual([72, 44])
    expect([dc.left - dl.right, dr.left - dc.right]).toEqual([8, 8])
    expect(row('ST').getBoundingClientRect().left).toBe(dc.left)

    await page.viewport(DESKTOP, 720)
    expect(
      row('DC').getBoundingClientRect().left - row('DL').getBoundingClientRect().right,
    ).toBeGreaterThan(8)
  })

  it('draw each rating star at 24px in a 44px target, with 44px options beside them', async () => {
    await page.viewport(PHONE, 800)
    await render(RatingsInForm, { initial: { floor: 3 } })

    const slider = page.getByRole('slider', { name: 'Current ability' }).element()
    const stars = [...slider.querySelectorAll('svg')]
    expect(height(slider)).toBe(44)
    expect(stars.map(width)).toEqual([24, 24, 24, 24, 24])
    expect(stars[1].getBoundingClientRect().left - stars[0].getBoundingClientRect().left).toBe(44)
    // Five 44px squares, the border inside the outer ones: Figma's 220.
    expect(width(slider)).toBe(5 * 44)

    const youth = page.getByText('Youth scale').element()
    const add = page.getByRole('button', { name: '+ Add a ceiling' }).element()
    expect(height(youth)).toBeGreaterThanOrEqual(44)
    expect(height(add)).toBeGreaterThanOrEqual(44)

    await userEvent.click(add)
    const remove = page.getByRole('button', { name: 'Remove the ceiling' }).element()
    expect(Math.min(width(remove), height(remove))).toBeGreaterThanOrEqual(44)
  })
})

describe('controls from sm up', () => {
  it('keep the desktop sizes: 32px controls and 20px stars', async () => {
    await renderAll(DESKTOP)
    await render(RatingsInForm)

    expect(controls().map(height)).toEqual([32, 28, 28, 32, 32, 32, 32, 32])
    const star = page
      .getByRole('slider', { name: 'Current ability' })
      .element()
      .querySelector('svg')!
    expect(width(star)).toBe(20)
  })

  it('keep menu items 26px tall', async () => {
    expect(await menuItemHeights(DESKTOP)).toEqual({
      Item: 26,
      Checkbox: 26,
      Radio: 26,
      Submenu: 26,
      Inside: 26,
    })
  })
})
