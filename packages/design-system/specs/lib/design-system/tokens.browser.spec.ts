import { afterEach, describe, expect, it } from 'vite-plus/test'
import '#lib/design-system/tokens.css'
import { contrast, luminance, tokenIn } from './testing/colour.ts'

type Theme = 'light' | 'dark'
const THEMES: Theme[] = ['light', 'dark']

afterEach(() => document.body.replaceChildren())

// The palette as the author chose it (client ticket 03, preset P7), with the
// hollow outline raised to 3:1 and the grey moved to stay apart from it
// (ADR 0016 §7.3).
const EXPECTED: Record<Theme, Record<string, string>> = {
  light: {
    '--bg': '#fdfcdc',
    '--text': '#1b264f',
    '--text-muted': '#8c1c13',
    '--accent': '#8c1c13',
    '--star-gold': '#b07d00',
    '--star-grey': '#515962',
    '--star-hollow': '#7b79ac',
  },
  dark: {
    '--bg': '#1b264f',
    '--text': '#fdfcdc',
    '--text-muted': '#cdd0bc',
    '--accent': '#a7a5c6',
    '--star-gold': '#f2c94f',
    '--star-grey': '#abb2ba',
    '--star-hollow': '#7882ac',
  },
}

describe('the colour tokens', () => {
  it.each(THEMES)('hold the chosen palette in %s', (theme) => {
    for (const [token, value] of Object.entries(EXPECTED[theme])) {
      expect(tokenIn(theme, token), token).toBe(value)
    }
  })

  it.each(THEMES)('keep every text colour at 4.5:1 or better in %s', (theme) => {
    const bg = tokenIn(theme, '--bg')
    for (const token of ['--text', '--text-muted', '--text-placeholder', '--accent', '--error']) {
      expect(contrast(tokenIn(theme, token), bg), token).toBeGreaterThanOrEqual(4.5)
    }
  })

  // A control's edge is all that marks it out, so it needs 3:1 (WCAG 1.4.11).
  it.each(THEMES)('keep the edge of a control at 3:1 or better in %s', (theme) => {
    for (const ground of ['--bg', '--raised']) {
      expect(
        contrast(tokenIn(theme, '--border-strong'), tokenIn(theme, ground)),
        ground,
      ).toBeGreaterThanOrEqual(3)
    }
  })

  it.each(THEMES)('keep the error red apart from the accent in %s', (theme) => {
    expect(tokenIn(theme, '--error')).not.toBe(tokenIn(theme, '--accent'))
  })

  // ADR 0016 §7.3: in the prototype's dark theme they were one colour, and a
  // 3.5–4.5 range read as a plain 3.5.
  it.each(THEMES)('make headroom grey and an empty outline contrast in %s', (theme) => {
    expect(
      contrast(tokenIn(theme, '--star-grey'), tokenIn(theme, '--star-hollow')),
    ).toBeGreaterThanOrEqual(1.75)
  })

  // A half star is gold on one side and headroom grey on the other, so the
  // split has to show at 12px.
  it.each(THEMES)('keep star gold and headroom grey apart in %s', (theme) => {
    expect(
      contrast(tokenIn(theme, '--star-gold'), tokenIn(theme, '--star-grey')),
    ).toBeGreaterThanOrEqual(1.3)
  })

  // An empty star is only its outline, a graphic (WCAG 1.4.11): 3:1 on every
  // ground a star sits on.
  it.each(THEMES)('draw an empty star outline at 3:1 or better in %s', (theme) => {
    for (const ground of ['--bg', '--surface', '--surface-2', '--selected', '--raised']) {
      expect(
        contrast(tokenIn(theme, '--star-hollow'), tokenIn(theme, ground)),
        ground,
      ).toBeGreaterThanOrEqual(3)
    }
  })

  // A raised card reads as nearer than the page only if it is the lighter of
  // the two, in both themes.
  it.each(THEMES)('raise a card lighter than the canvas in %s', (theme) => {
    expect(luminance(tokenIn(theme, '--raised'))).toBeGreaterThan(
      luminance(tokenIn(theme, '--canvas')),
    )
    for (const token of ['--text', '--text-muted', '--accent', '--error']) {
      expect(
        contrast(tokenIn(theme, token), tokenIn(theme, '--raised')),
        token,
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  // A selected card sinks: darker than the raised card it sits among, with
  // its text still readable.
  it.each(THEMES)('sink a selected card below the raised one in %s', (theme) => {
    const selected = tokenIn(theme, '--selected')
    expect(luminance(selected)).toBeLessThan(luminance(tokenIn(theme, '--raised')))
    for (const token of ['--text', '--text-muted']) {
      expect(contrast(tokenIn(theme, token), selected), token).toBeGreaterThanOrEqual(4.5)
    }
  })

  // The field view's bands are graphics (WCAG 1.4.11), each its own colour.
  it.each(THEMES)('draw the four field-view bands apart, at 3:1 or better, in %s', (theme) => {
    const bands = ['keeper', 'defence', 'midfield', 'attack'].map((b) =>
      tokenIn(theme, `--band-${b}`),
    )
    expect(new Set(bands).size).toBe(4)
    for (const band of bands) {
      expect(contrast(band, tokenIn(theme, '--bg')), band).toBeGreaterThanOrEqual(3)
      expect(contrast(band, tokenIn(theme, '--surface')), band).toBeGreaterThanOrEqual(3)
    }
  })

  // A warning pill: its marker readable on the fill, and its edge (the part
  // that marks the pill's boundary, WCAG 1.4.11) at 3:1 on every ground.
  it.each(THEMES)('draw a warning readable and bounded in %s', (theme) => {
    expect(
      contrast(tokenIn(theme, '--warning-text'), tokenIn(theme, '--warning')),
    ).toBeGreaterThanOrEqual(4.5)
    for (const ground of ['--bg', '--surface', '--raised']) {
      expect(
        contrast(tokenIn(theme, '--warning-edge'), tokenIn(theme, ground)),
        ground,
      ).toBeGreaterThanOrEqual(3)
    }
    expect(tokenIn(theme, '--warning')).not.toBe(tokenIn(theme, '--error'))
  })

  // A status pill's text sits on its own fill, so each kind reaches 4.5:1 there.
  it.each(THEMES)('keep each status pill readable on its fill in %s', (theme) => {
    const pairs: [string, string][] = [
      ['--text', '--pill-info-bg'],
      ['--pill-neutral-text', '--pill-neutral-bg'],
      ['--bg', '--pill-danger'],
      ['--pill-error-text', '--pill-error-bg'],
      ['--pill-success-text', '--pill-success-bg'],
    ]
    for (const [text, fill] of pairs) {
      expect(contrast(tokenIn(theme, text), tokenIn(theme, fill)), fill).toBeGreaterThanOrEqual(4.5)
    }
  })

  // A position card is `--bg` on the grass, so each stripe sets the card off
  // at 3:1, and a picked card's `--text` edge stands out from the grass too.
  it.each(THEMES)('set a position card off the pitch at 3:1 or better in %s', (theme) => {
    for (const stripe of ['--pitch', '--pitch-alt']) {
      expect(
        contrast(tokenIn(theme, stripe), tokenIn(theme, '--bg')),
        stripe,
      ).toBeGreaterThanOrEqual(3)
      expect(
        contrast(tokenIn(theme, stripe), tokenIn(theme, '--text')),
        stripe,
      ).toBeGreaterThanOrEqual(3)
    }
  })

  it('lets a region force a theme inside the other one', () => {
    const outer = document.createElement('div')
    outer.dataset.theme = 'light'
    const inner = document.createElement('div')
    inner.dataset.theme = 'dark'
    outer.append(inner)
    document.body.append(outer)

    expect(getComputedStyle(inner).getPropertyValue('--bg').trim()).toBe('#1b264f')
  })
})

describe('the scales', () => {
  const root = () => getComputedStyle(document.documentElement)

  it('draws stars at 12, 14 and 20 px only', () => {
    expect(['--star-sm', '--star-md', '--star-lg'].map((t) => root().getPropertyValue(t))).toEqual([
      '12px',
      '14px',
      '20px',
    ])
  })

  it('spaces on a 4px grid with a 2px step', () => {
    const steps = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => root().getPropertyValue(`--space-${n}`))
    expect(steps).toEqual(['2px', '4px', '8px', '12px', '16px', '24px', '32px', '48px'])
  })
})
