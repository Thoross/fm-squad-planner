// Test helpers: read a token as a theme declares it, and WCAG contrast.

/** A token's value inside a region forced to `theme`. */
export function tokenIn(theme: 'light' | 'dark', token: string): string {
  const region = document.createElement('div')
  region.dataset.theme = theme
  document.body.append(region)
  const value = getComputedStyle(region).getPropertyValue(token).trim()
  region.remove()
  return value
}

/** The WCAG contrast ratio of two colours, `#rrggbb` or `rgb(r, g, b)`. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** WCAG relative luminance, 0 for black to 1 for white. */
export function luminance(colour: string): number {
  const [r, g, b] = channels(colour).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function channels(colour: string): number[] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(colour)
  if (hex) {
    return hex.slice(1).map((h) => parseInt(h, 16))
  }
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(colour)
  if (rgb) {
    return rgb.slice(1).map(Number)
  }
  throw new Error(`Not a colour: ${colour}`)
}
