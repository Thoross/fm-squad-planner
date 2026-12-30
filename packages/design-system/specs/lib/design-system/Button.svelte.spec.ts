// The destructive button writes in the error colour on a tint of it, so its
// contrast depends on the tint, the surface below it and the state (sc-208).
import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createRawSnippet, type Component } from 'svelte'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import * as AlertDialog from '#lib/components/ui/alert-dialog/index.ts'
import { Button } from '#lib/components/ui/button/index.ts'
import * as Dialog from '#lib/components/ui/dialog/index.ts'
import { contrast } from './testing/colour.ts'

const children = createRawSnippet(() => ({ render: () => '<span>Delete</span>' }))

/** The colour that `layers` make, painted bottom first. */
const painted = (...layers: string[]): string => {
  const context = document.createElement('canvas').getContext('2d')!
  for (const layer of layers) {
    context.fillStyle = layer
    context.fillRect(0, 0, 1, 1)
  }
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return `rgb(${r}, ${g}, ${b})`
}

const renderOn = async (theme: 'light' | 'dark', surface: string) => {
  document.documentElement.dataset.theme = theme
  document.body.style.backgroundColor = `var(${surface})`
  await render(Button, { variant: 'destructive', class: 'transition-none', children })
  const button = page.getByRole('button', { name: 'Delete' })
  await userEvent.unhover(button)
  return button
}

const look = (button: Element) => {
  const { color, backgroundColor, borderTopColor } = getComputedStyle(button)
  const surface = getComputedStyle(document.body).backgroundColor
  return {
    label: contrast(painted(color), painted(surface, backgroundColor)),
    edge: contrast(painted(surface, borderTopColor), painted(surface)),
    fill: backgroundColor,
  }
}

afterEach(() => {
  delete document.documentElement.dataset.theme
  document.body.removeAttribute('style')
})

describe('the destructive button', () => {
  it.each<['light' | 'dark', string]>([
    ['light', '--bg'],
    ['light', '--raised'],
    ['dark', '--bg'],
    ['dark', '--raised'],
  ])('has a readable label and a hover edge in %s on %s', async (theme, surface) => {
    const button = await renderOn(theme, surface)
    const rest = look(button.element())
    expect(rest.label).toBeGreaterThanOrEqual(4.5)
    expect(rest.edge).toBe(1)

    await userEvent.hover(button)
    const hover = look(button.element())
    expect(hover.label).toBeGreaterThanOrEqual(4.5)
    // The edge is all that marks hover, so it needs 3:1 (WCAG 1.4.11).
    expect(hover.edge).toBeGreaterThanOrEqual(3)
    expect(hover.fill).toBe(rest.fill)
  })

  it.each(['light', 'dark'] as const)(
    'shows hover while it has keyboard focus in %s',
    async (theme) => {
      const button = await renderOn(theme, '--bg')
      ;(button.element() as HTMLElement).focus({ focusVisible: true } as FocusOptions)
      expect(button.element().matches(':focus-visible')).toBe(true)
      const focused = look(button.element())

      await userEvent.hover(button)
      const hover = look(button.element())
      expect(hover.edge).toBeGreaterThan(focused.edge)
      expect(hover.edge).toBeGreaterThanOrEqual(3)
    },
  )
})

// A fill here would sit under the button and take the light label below 4.5:1.
describe('a dialog footer', () => {
  it.each<[string, Component]>([
    ['dialog', Dialog.Footer as Component],
    ['alert dialog', AlertDialog.Footer as Component],
  ])('shows the %s surface behind its buttons', async (_, Footer) => {
    const { container } = await render(Footer, { children } as object)
    const footer = container.querySelector('[data-slot$="dialog-footer"]')!
    expect(getComputedStyle(footer).backgroundColor).toBe('rgba(0, 0, 0, 0)')
  })
})
