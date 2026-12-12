import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Stars from '#lib/design-system/Stars.svelte'
import { contrast, tokenIn } from './testing/colour.ts'

type Theme = 'light' | 'dark'

afterEach(() => delete document.documentElement.dataset.theme)
type Drawn = 'gold' | 'grey' | 'hollow'

/** Each half star as a reader sees it, left to right, read from the paint. */
function drawn(theme: Theme): Drawn[] {
  const rgb = (token: string) => {
    const probe = document.createElement('i')
    probe.style.color = tokenIn(theme, token)
    document.body.append(probe)
    const value = getComputedStyle(probe).color
    probe.remove()
    return value
  }
  const gold = rgb('--star-gold')
  const grey = rgb('--star-grey')
  const hollow = rgb('--star-hollow')

  return [...document.querySelectorAll('svg path')].map((path) => {
    const { fill, stroke } = getComputedStyle(path)
    if (fill === gold) {
      return 'gold'
    }
    if (fill === grey) {
      return 'grey'
    }
    if (fill === 'none' && stroke === hollow) {
      return 'hollow'
    }
    throw new Error(`Unexpected paint: fill ${fill}, stroke ${stroke}`)
  })
}

const halves = (gold: number, grey: number) =>
  [
    ...Array<Drawn>(gold).fill('gold'),
    ...Array<Drawn>(grey).fill('grey'),
    ...Array<Drawn>(10 - gold - grey).fill('hollow'),
  ] as Drawn[]

async function renderIn(theme: Theme, props: Parameters<typeof render<typeof Stars>>[1]) {
  document.documentElement.dataset.theme = theme
  return await render(Stars, props)
}

describe('current ability', () => {
  it.each<Theme>(['light', 'dark'])('draws first-team stars gold in %s', async (theme) => {
    await renderIn(theme, { rating: { kind: 'current_ability', stars: 3.5, scale: 'first_team' } })
    expect(drawn(theme)).toEqual(halves(7, 0))
  })

  it.each<Theme>(['light', 'dark'])('draws youth stars grey in %s', async (theme) => {
    await renderIn(theme, { rating: { kind: 'current_ability', stars: 2, scale: 'youth' } })
    expect(drawn(theme)).toEqual(halves(0, 4))
  })

  it('is named by its text form and described by its full label', async () => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 3.5, scale: 'youth' } })

    const rating = page.getByRole('img', { name: '3.5 Y' })
    await expect.element(rating).toBeVisible()
    await expect
      .element(rating)
      .toHaveAccessibleDescription('Current ability 3.5 of 5 stars, youth scale')
  })
})

describe('potential ability', () => {
  it.each<Theme>(['light', 'dark'])(
    'draws gold to the floor, grey headroom to the ceiling and hollow beyond in %s',
    async (theme) => {
      await renderIn(theme, { rating: { kind: 'potential_ability', floor: 2, ceiling: 4.5 } })
      expect(drawn(theme)).toEqual(halves(4, 5))
    },
  )

  it('has no headroom when the potential is fixed', async () => {
    await renderIn('light', { rating: { kind: 'potential_ability', floor: 3, ceiling: 3 } })
    expect(drawn('light')).toEqual(halves(6, 0))
  })

  it('is named by its text form and described by its full label', async () => {
    await render(Stars, { rating: { kind: 'potential_ability', floor: 2, ceiling: 4.5 } })

    const rating = page.getByRole('img', { name: '2–4.5' })
    await expect.element(rating).toHaveAccessibleDescription('Potential 2 to 4.5 of 5 stars')
  })

  // ADR 0016 §7.3: a 3.5–4.5 range must not read as a plain 3.5.
  it.each<Theme>(['light', 'dark'])(
    'paints headroom so it contrasts with an empty outline in %s',
    async (theme) => {
      await renderIn(theme, { rating: { kind: 'potential_ability', floor: 3.5, ceiling: 4.5 } })
      const paths = [...document.querySelectorAll('svg path')].map((p) => getComputedStyle(p))
      const headroom = paths[7].fill
      const outline = paths[9].stroke
      expect(contrast(headroom, outline)).toBeGreaterThanOrEqual(1.75)
    },
  )
})

describe('a stored 0', () => {
  it('draws and reads as half a star', async () => {
    await renderIn('light', { rating: { kind: 'current_ability', stars: 0, scale: 'first_team' } })

    expect(drawn('light')).toEqual(halves(1, 0))
    await expect.element(page.getByRole('img', { name: '0.5 FT' })).toBeVisible()
  })

  it('leaves the stored value unchanged', async () => {
    const rating = { kind: 'potential_ability', floor: 0, ceiling: 0 } as const
    await renderIn('light', { rating })

    expect(drawn('light')).toEqual(halves(1, 0))
    expect(rating).toEqual({ kind: 'potential_ability', floor: 0, ceiling: 0 })
  })
})

describe('sizes', () => {
  it.each([
    ['sm', 12],
    ['md', 14],
    ['16', 16],
    ['lg', 20],
  ] as const)('draws %s stars %spx square', async (size, px) => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 1, scale: 'youth' }, size })

    for (const star of document.querySelectorAll('svg')) {
      const box = star.getBoundingClientRect()
      expect([box.width, box.height]).toEqual([px, px])
    }
  })

  it('defaults to the squad-table size, 14px', async () => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 1, scale: 'youth' } })
    expect(document.querySelector('svg')?.getBoundingClientRect().width).toBe(14)
  })
})

describe('a changed rating', () => {
  it('redraws, renames and resizes in place', async () => {
    const view = await renderIn('light', {
      rating: { kind: 'current_ability', stars: 1, scale: 'youth' },
      size: 'sm',
    })

    await view.rerender({ rating: { kind: 'potential_ability', floor: 2, ceiling: 3 }, size: 'lg' })

    expect(drawn('light')).toEqual(halves(4, 2))
    await expect.element(page.getByRole('img', { name: '2–3' })).toBeVisible()
    expect(document.querySelector('svg')?.getBoundingClientRect().width).toBe(20)
  })
})

describe('the text form on demand', () => {
  it('is hidden until asked for', async () => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 4, scale: 'first_team' } })
    await expect.element(page.getByText('4 FT')).not.toBeVisible()
  })

  it('shows on hover', async () => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 4, scale: 'first_team' } })

    await userEvent.hover(page.getByRole('img', { name: '4 FT' }))

    await expect.element(page.getByText('4 FT')).toBeVisible()
  })

  it('shows on keyboard focus', async () => {
    await render(Stars, { rating: { kind: 'current_ability', stars: 4, scale: 'first_team' } })

    // The test page starts without focus, so Tab would go nowhere.
    await userEvent.click(document.body, { position: { x: 1, y: 300 } })
    await userEvent.tab()

    await expect.element(page.getByRole('img', { name: '4 FT' })).toHaveFocus()
    await expect.element(page.getByText('4 FT')).toBeVisible()
  })
})
