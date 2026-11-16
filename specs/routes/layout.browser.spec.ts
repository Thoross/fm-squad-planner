import { afterEach, describe, expect, it } from 'vitest'
import '../../src/routes/layout.css'

afterEach(() => document.body.replaceChildren())

describe('body links', () => {
  it.each(['light', 'dark'])('are underlined in %s', (theme) => {
    const region = document.createElement('div')
    region.dataset.theme = theme
    const link = document.createElement('a')
    link.href = '#somewhere'
    link.textContent = 'a link'
    region.append(link)
    document.body.append(region)

    expect(getComputedStyle(link).textDecorationLine).toBe('underline')
  })
})

describe('the type and radius scales', () => {
  const root = () => getComputedStyle(document.documentElement)

  it('has the type scale 10/12/13/14/16/20/24/32 and nothing else', () => {
    const sizes = ['2xs', 'xs', 'sm', 'base', 'md', 'lg', 'xl', '2xl'].map((s) =>
      root().getPropertyValue(`--text-${s}`),
    )
    expect(sizes).toEqual(['10px', '12px', '13px', '14px', '16px', '20px', '24px', '32px'])
    expect(root().getPropertyValue('--text-3xl')).toBe('')
  })

  it('has the radii 3 and 6 and nothing else', () => {
    expect([
      root().getPropertyValue('--radius-sm'),
      root().getPropertyValue('--radius-md'),
    ]).toEqual(['3px', '6px'])
    expect(root().getPropertyValue('--radius-lg')).toBe('')
  })
})

describe('the body', () => {
  it('sets text at 14px on the theme background', () => {
    const body = getComputedStyle(document.body)
    expect(body.fontSize).toBe('14px')
    expect(body.backgroundColor).toBe('rgb(253, 252, 220)')
  })
})
