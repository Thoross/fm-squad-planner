import { afterEach, describe, expect, it } from 'vite-plus/test'
import { cdp } from 'vite-plus/test/browser'
import '../src/styles.css'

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

  // lg and xl are the shadcn-svelte primitives' control and card radii
  // (ADR 0027).
  it('has the radii 3, 6, 6 and 8 and nothing else', () => {
    expect(
      ['sm', 'md', 'lg', 'xl'].map((size) => root().getPropertyValue(`--radius-${size}`)),
    ).toEqual(['3px', '6px', '6px', '8px'])
    expect(root().getPropertyValue('--radius-2xl')).toBe('')
  })
})

describe('the body', () => {
  it('sets text at 14px on the theme background', () => {
    const body = getComputedStyle(document.body)
    expect(body.fontSize).toBe('14px')
    expect(body.backgroundColor).toBe('rgb(253, 252, 220)')
  })
})

describe('the dark: variant', () => {
  const emulateOsScheme = (value: 'light' | 'dark') =>
    cdp().send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value }],
    })

  afterEach(async () => {
    delete document.documentElement.dataset.theme
    await emulateOsScheme('light')
  })

  it.each(['<html>', 'a region below it'])(
    'follows a dark OS until data-theme="light" on %s opts out',
    async (where) => {
      const region = document.createElement('div')
      const el = document.createElement('div')
      el.className = 'bg-input dark:bg-input/30'
      region.append(el)
      document.body.append(region)
      const light = getComputedStyle(el).backgroundColor
      await emulateOsScheme('dark')
      expect(getComputedStyle(el).backgroundColor).not.toBe(light)

      const themed = where === '<html>' ? document.documentElement : region
      themed.dataset.theme = 'light'
      expect(getComputedStyle(el).backgroundColor).toBe(light)
    },
  )
})
