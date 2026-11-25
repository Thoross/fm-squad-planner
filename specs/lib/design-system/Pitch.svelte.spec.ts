// The pitch: grass with hidden markings, its lines of position cards centred,
// and more room between the lines on wide screens.
import { page } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import PitchHarness from './testing/PitchHarness.svelte'

describe('the pitch', () => {
  it('hides its markings and holds its cards', async () => {
    render(PitchHarness)

    const pitch = page.getByLabelText('Pitch', { exact: true }).element()
    expect(pitch.querySelector('.markings')!.getAttribute('aria-hidden')).toBe('true')
    await expect.element(page.getByRole('button')).toHaveLength(5)
  })

  it('centres a lone position in the middle, a quarter of the width', async () => {
    render(PitchHarness)

    const [line] = document.querySelectorAll<HTMLElement>('[data-slot="pitch-line"]')
    const striker = line.querySelector('button')!.getBoundingClientRect()
    const box = line.getBoundingClientRect()
    expect(Math.abs(striker.left + striker.width / 2 - (box.left + box.width / 2))).toBeLessThan(2)
    expect(striker.width).toBeLessThan(box.width / 4 + 1)
  })

  it('draws a bare pitch, and empty lines', async () => {
    render(PitchHarness, { empty: true })

    await expect.element(page.getByLabelText('Bare pitch')).toBeInTheDocument()
    await expect.element(page.getByLabelText('Empty lines')).toBeInTheDocument()
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })
})
