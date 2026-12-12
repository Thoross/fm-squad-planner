import { page, userEvent } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import { HALF_WINDOW_MS } from '#lib/ratings/slider.ts'
import SliderInForm from './testing/SliderInForm.svelte'
import { slider as named } from './testing/ratingFields.ts'

const slider = () => named('Current ability')

/** Render a slider and give it focus by keyboard, from the button before it. */
async function focused(props: { value?: number | null; min?: number } = {}) {
  await render(SliderInForm, props)
  await userEvent.click(page.getByRole('button', { name: 'Before' }))
  await userEvent.tab()
  await expect.element(slider()).toHaveFocus()
}

const expectValue = async (now: number, text: string) => {
  await expect.element(slider()).toHaveAttribute('aria-valuenow', String(now))
  await expect.element(slider()).toHaveAttribute('aria-valuetext', text)
}

afterEach(() => vi.useRealTimers())

describe('as an ARIA slider', () => {
  it('is one Tab stop between the controls around it', async () => {
    await focused({ value: 3 })
    await userEvent.tab()
    await expect.element(page.getByRole('button', { name: 'After' })).toHaveFocus()
  })

  it('is named by its label and gives its range', async () => {
    await render(SliderInForm, { value: 3 })
    await expect.element(slider()).toHaveAttribute('aria-valuemin', '0.5')
    await expect.element(slider()).toHaveAttribute('aria-valuemax', '5')
  })

  it('reads the short text form as its value', async () => {
    await render(SliderInForm, { value: 3.5 })
    await expectValue(3.5, '3.5 FT')
  })

  it('reads a stored 0 as the half star it draws, never below its minimum', async () => {
    await render(SliderInForm, { value: 0 })
    await expectValue(0.5, '0.5 FT')
  })

  it('reads `not set` when empty, with no value', async () => {
    await render(SliderInForm, {})
    await expect.element(slider()).toHaveAttribute('aria-valuetext', 'not set')
    await expect.element(slider()).not.toHaveAttribute('aria-valuenow')
  })

  it('draws the stars with no text beside them', async () => {
    await render(SliderInForm, { value: 3.5 })
    expect(document.querySelectorAll('[role="slider"] svg')).toHaveLength(5)
    expect(document.querySelector('[role="slider"]')?.textContent?.trim()).toBe('')
    expect(page.getByText('3.5 FT').query()).toBeNull()
  })

  it('draws every star hollow when empty', async () => {
    await render(SliderInForm, {})
    const paths = [...document.querySelectorAll('[role="slider"] path')]
    expect(paths.map((path) => path.getAttribute('fill'))).toEqual(Array(10).fill('none'))
  })
})

describe('the keys', () => {
  it.each([
    ['{ArrowRight}', 3.5, '3.5 FT'],
    ['{ArrowUp}', 3.5, '3.5 FT'],
    ['{ArrowLeft}', 2.5, '2.5 FT'],
    ['{ArrowDown}', 2.5, '2.5 FT'],
    ['{PageUp}', 4, '4 FT'],
    ['{PageDown}', 2, '2 FT'],
    ['{Home}', 0.5, '0.5 FT'],
    ['{End}', 5, '5 FT'],
    ['0', 0.5, '0.5 FT'],
    ['1', 1, '1 FT'],
    ['2', 2, '2 FT'],
    ['3', 3, '3 FT'],
    ['4', 4, '4 FT'],
    ['5', 5, '5 FT'],
  ])('%s from 3 sets %s', async (keys, now, text) => {
    await focused({ value: 3 })
    await userEvent.keyboard(keys)
    await expectValue(now, text)
  })

  it('→ from empty sets the minimum', async () => {
    await focused({})
    await userEvent.keyboard('{ArrowRight}')
    await expectValue(0.5, '0.5 FT')
  })

  it('stops at a raised minimum', async () => {
    await focused({ value: 3, min: 2.5 })
    await userEvent.keyboard('{ArrowDown}{ArrowDown}')
    await expectValue(2.5, '2.5 FT')
  })

  it('PageUp from empty sets a whole star, and PageDown leaves it empty', async () => {
    await focused({})
    await userEvent.keyboard('{PageDown}')
    await expect.element(slider()).toHaveAttribute('aria-valuetext', 'not set')
    await userEvent.keyboard('{PageUp}')
    await expectValue(1, '1 FT')
  })

  const halves = ['0', '1', '2', '3', '4'].flatMap((digit) =>
    ['5', '.'].map((half) => [digit, half, Math.max(0.5, Number(digit) + 0.5)] as const),
  )
  it.each(halves)('%s then %s adds the half', async (digit, half, now) => {
    await focused({})
    await userEvent.keyboard(`${digit}${half}`)
    await expectValue(now, `${now} FT`)
  })

  it('a 5 after the window sets 5', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    await focused({})
    await userEvent.keyboard('3')
    vi.setSystemTime(Date.now() + HALF_WINDOW_MS)
    await userEvent.keyboard('5')
    await expectValue(5, '5 FT')
  })

  it('leaves Tab and other keys to the browser', async () => {
    await focused({ value: 3 })
    await userEvent.keyboard('x')
    await expectValue(3, '3 FT')
  })

  it('forwards Enter as a submit to the form', async () => {
    const onsubmit = vi.fn()
    await render(SliderInForm, { value: 3, onsubmit })
    await userEvent.click(page.getByRole('button', { name: 'Before' }))
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onsubmit).toHaveBeenCalledOnce()
  })
})

describe('the pointer', () => {
  const star = (n: number) => document.querySelectorAll('[role="slider"] svg')[n - 1]
  const leftHalf = { x: 4, y: 10 }
  const rightHalf = { x: 16, y: 10 }

  it('a click on a half star sets the value there and takes focus', async () => {
    await render(SliderInForm, {})
    await userEvent.pointer({ target: star(3), coords: leftHalf, keys: '[MouseLeft]' })
    await expectValue(2.5, '2.5 FT')
    await expect.element(slider()).toHaveFocus()
  })

  it('a drag follows the pointer in half stars until release, even off the stars', async () => {
    await render(SliderInForm, {})
    await userEvent.pointer({ target: star(1), coords: rightHalf, keys: '[MouseLeft>]' })
    await expectValue(1, '1 FT')
    await expect.element(slider()).toHaveFocus()

    await userEvent.pointer({ target: star(4), coords: leftHalf })
    await expectValue(3.5, '3.5 FT')

    const end = star(5).getBoundingClientRect()
    await userEvent.pointer({ coords: { x: end.right + 80, y: end.top + 300 } })
    await expectValue(5, '5 FT')

    await userEvent.pointer({ keys: '[/MouseLeft]' })
    await userEvent.pointer({ target: star(2), coords: leftHalf })
    await expectValue(5, '5 FT')
  })

  it('the keyboard picks up from the dragged value', async () => {
    await render(SliderInForm, {})
    await userEvent.pointer({ target: star(2), coords: rightHalf, keys: '[MouseLeft]' })
    await userEvent.keyboard('{ArrowRight}')
    await expectValue(2.5, '2.5 FT')
  })

  it('ignores the right button', async () => {
    await render(SliderInForm, { value: 3 })
    await userEvent.pointer({ target: star(1), coords: leftHalf, keys: '[MouseRight]' })
    await expectValue(3, '3 FT')
  })
})

describe('the half-star hint', () => {
  const hint = () => page.getByText('← → half a star · 3 then 5 = 3.5')

  it('is muted and hidden from assistive technology', async () => {
    await render(SliderInForm, {})
    await expect.element(hint()).toHaveAttribute('aria-hidden', 'true')

    const muted = document.createElement('i')
    muted.style.color = 'var(--text-muted)'
    document.body.append(muted)
    expect(getComputedStyle(hint().element()).color).toBe(getComputedStyle(muted).color)
    muted.remove()
  })

  it('shows only while the slider is focused', async () => {
    await render(SliderInForm, {})
    await expect.element(hint()).not.toBeVisible()

    await userEvent.click(page.getByRole('button', { name: 'Before' }))
    await userEvent.tab()
    await expect.element(hint()).toBeVisible()

    await userEvent.tab()
    await expect.element(hint()).not.toBeVisible()
  })
})
