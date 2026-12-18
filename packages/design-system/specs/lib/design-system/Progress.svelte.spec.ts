// Progress is both Budget's share-of-the-bill bar and its wage-budget meter:
// one component with a size and a tone, full (not overflowing) past max.
import { describe, expect, it } from 'vite-plus/test'
import { page } from 'vite-plus/test/browser'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import { Progress } from '#lib/components/ui/progress/index.ts'

const bar = () => page.getByRole('progressbar')
const indicator = () =>
  bar().element().querySelector<HTMLElement>('[data-slot="progress-indicator"]')!
const colourOf = (cssVar: string) => {
  const probe = document.createElement('div')
  probe.style.color = `var(${cssVar})`
  document.body.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  return colour
}

describe('progress', () => {
  it('is a 4px progressbar filled in the primary colour by default', async () => {
    await render(Progress, { value: 40, 'aria-label': 'Share of the bill' })
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '40')
    expect(bar().element().getBoundingClientRect().height).toBe(4)
    expect(getComputedStyle(indicator()).backgroundColor).toBe(colourOf('--color-primary'))
  })

  it('is taller at size lg and fills in destructive with the destructive tone', async () => {
    await render(Progress, {
      value: 105,
      max: 100,
      size: 'lg',
      tone: 'destructive',
      'aria-label': 'Wage budget used',
    })
    expect(bar().element().getBoundingClientRect().height).toBe(8)
    expect(getComputedStyle(indicator()).backgroundColor).toBe(colourOf('--color-destructive'))
    const track = bar().element().getBoundingClientRect()
    const fill = indicator().getBoundingClientRect()
    // Over budget, the meter is full from its start: no gap on the left.
    expect(fill.left).toBeLessThanOrEqual(track.left)
    // Over max it reads as full: a valid transform and aria-valuenow within max.
    expect(indicator().style.transform).not.toBe('')
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '100')
  })
})
