// The pitch: grass with hidden markings, its lines of position cards each in
// its own of FM's five columns, and more room between the lines on wide screens.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import PitchHarness from './testing/PitchHarness.svelte'

describe('the pitch', () => {
  it('hides its markings and holds its cards', async () => {
    await render(PitchHarness)

    const pitch = page.getByLabelText('Pitch', { exact: true }).element()
    expect(pitch.querySelector('.markings')!.getAttribute('aria-hidden')).toBe('true')
    await expect.element(page.getByRole('button')).toHaveLength(6)
  })

  it('puts each position in its column of five, gaps left empty', async () => {
    await render(PitchHarness)

    const [line] = document.querySelectorAll<HTMLElement>('[data-slot="pitch-line"]')
    const box = line.getBoundingClientRect()
    const centres = [...line.querySelectorAll('button')].map((card) => {
      const r = card.getBoundingClientRect()
      return (r.left + r.width / 2 - box.left) / box.width
    })
    // ML in the first column, ST in the third: a fifth of the width apart, twice.
    expect(centres[0]).toBeLessThan(0.15)
    expect(Math.abs(centres[1] - 0.5)).toBeLessThan(0.01)
    expect(line.querySelector('button')!.getBoundingClientRect().width).toBeLessThan(
      box.width / 5 + 1,
    )
  })

  it('draws a bare pitch, and empty lines', async () => {
    await render(PitchHarness, { empty: true })

    await expect.element(page.getByLabelText('Bare pitch')).toBeInTheDocument()
    await expect.element(page.getByLabelText('Empty lines')).toBeInTheDocument()
    expect(page.getByRole('button').elements()).toHaveLength(0)
  })
})
