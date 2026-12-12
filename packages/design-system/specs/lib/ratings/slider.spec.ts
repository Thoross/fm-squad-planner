import { describe, expect, it } from 'vite-plus/test'
import {
  HALF_WINDOW_MS,
  STAR_MIN,
  ceilingOpenedAbove,
  isRange,
  sliderKey,
  valueAtPointer,
  withFloor,
  type SliderState,
} from '#lib/ratings/slider.ts'

const at = (value: number | null, extra: Partial<SliderState> = {}): SliderState => ({
  value,
  min: STAR_MIN,
  pending: null,
  ...extra,
})

const press = (state: SliderState, key: string, now = 0) => sliderKey(state, key, now)?.value

describe('the half-star keys', () => {
  it.each(['ArrowRight', 'ArrowUp'])('%s adds half a star', (key) => {
    expect(press(at(3), key)).toBe(3.5)
  })

  it.each(['ArrowLeft', 'ArrowDown'])('%s takes half a star off', (key) => {
    expect(press(at(3), key)).toBe(2.5)
  })

  it.each(['ArrowRight', 'ArrowUp'])('%s from empty sets the minimum', (key) => {
    expect(press(at(null), key)).toBe(STAR_MIN)
    expect(press(at(null, { min: 2 }), key)).toBe(2)
  })

  it.each(['ArrowLeft', 'ArrowDown'])('%s from empty leaves it empty', (key) => {
    expect(sliderKey(at(null), key, 0)).toEqual({ value: null, pending: null })
  })

  it('stops at 5 and at the minimum', () => {
    expect(press(at(5), 'ArrowRight')).toBe(5)
    expect(press(at(STAR_MIN), 'ArrowLeft')).toBe(STAR_MIN)
    expect(press(at(3, { min: 3 }), 'ArrowDown')).toBe(3)
  })

  it('lifts a stored 0 to the minimum on the first step down', () => {
    expect(press(at(0), 'ArrowLeft')).toBe(STAR_MIN)
  })
})

describe('the whole-star and end keys', () => {
  it('PageUp and PageDown move a whole star', () => {
    expect(press(at(2.5), 'PageUp')).toBe(3.5)
    expect(press(at(2.5), 'PageDown')).toBe(1.5)
  })

  it('PageUp from empty counts the empty slider as half a star below the minimum', () => {
    expect(press(at(null), 'PageUp')).toBe(1)
  })

  it('PageDown from empty leaves it empty', () => {
    expect(press(at(null), 'PageDown')).toBeNull()
  })

  it('clamps whole-star moves to the range', () => {
    expect(press(at(4.5), 'PageUp')).toBe(5)
    expect(press(at(1, { min: 0.5 }), 'PageDown')).toBe(0.5)
  })

  it('Home sets the minimum and End sets 5, from empty too', () => {
    expect(press(at(null), 'Home')).toBe(STAR_MIN)
    expect(press(at(4, { min: 2 }), 'Home')).toBe(2)
    expect(press(at(null), 'End')).toBe(5)
  })
})

describe('the digits', () => {
  it.each([1, 2, 3, 4, 5])('%s sets that whole number', (digit) => {
    expect(press(at(null), String(digit))).toBe(digit)
  })

  it('0 sets the minimum, since 0 and half a star draw the same', () => {
    expect(press(at(3), '0')).toBe(STAR_MIN)
  })

  it('a digit below the minimum sets the minimum', () => {
    expect(press(at(4, { min: 3.5 }), '2')).toBe(3.5)
  })

  it.each(['5', '.'])('the digit then %s within the window adds the half', (half) => {
    const first = sliderKey(at(null), '3', 1000)!
    expect(first).toEqual({ value: 3, pending: { digit: 3, at: 1000 } })

    expect(sliderKey(at(3, { pending: first.pending }), half, 1000 + HALF_WINDOW_MS - 1)).toEqual({
      value: 3.5,
      pending: null,
    })
  })

  it('0 then 5 is half a star', () => {
    const first = sliderKey(at(null), '0', 0)!
    expect(press(at(first.value, { pending: first.pending }), '5', 10)).toBe(0.5)
  })

  it('5 then 5 stays at 5', () => {
    const first = sliderKey(at(null), '5', 0)!
    expect(press(at(5, { pending: first.pending }), '5', 10)).toBe(5)
  })

  it('a 5 after the window is the whole number 5', () => {
    const pending = { digit: 3, at: 0 }
    expect(sliderKey(at(3, { pending }), '5', HALF_WINDOW_MS)).toEqual({
      value: 5,
      pending: { digit: 5, at: HALF_WINDOW_MS },
    })
  })

  it('a . after the window is not handled', () => {
    expect(sliderKey(at(3, { pending: { digit: 3, at: 0 } }), '.', HALF_WINDOW_MS)).toBeNull()
  })

  it('a . with no digit before it is not handled', () => {
    expect(sliderKey(at(3), '.', 0)).toBeNull()
  })

  it('a half beyond the minimum floor is raised to it', () => {
    const pending = { digit: 1, at: 0 }
    expect(press(at(2, { min: 2, pending }), '.', 10)).toBe(2)
  })

  it('any other handled key drops the pending digit', () => {
    const pending = { digit: 3, at: 0 }
    expect(sliderKey(at(3, { pending }), 'ArrowRight', 10)).toEqual({ value: 3.5, pending: null })
  })

  it.each(['6', '9', 'a', 'Tab', 'Enter', ' '])('does not handle %j', (key) => {
    expect(sliderKey(at(3), key, 0)).toBeNull()
  })
})

describe('the pointer', () => {
  // Five 20px stars with a 3px gap: 0–20, 23–43, 46–66, 69–89, 92–112.
  const stars = [0, 23, 46, 69, 92].map((left) => ({ left, right: left + 20 }))

  it.each([
    [1, 0.5],
    [9.9, 0.5],
    [10, 1],
    [21, 1],
    [24, 1.5],
    [33, 2],
    [44.5, 2],
    [101, 4.5],
    [102, 5],
    [500, 5],
  ])('at x = %s sets %s', (x, value) => {
    expect(valueAtPointer(x, stars, STAR_MIN)).toBe(value)
  })

  it('left of the stars sets the minimum', () => {
    expect(valueAtPointer(-40, stars, STAR_MIN)).toBe(STAR_MIN)
  })

  it('never goes below the minimum', () => {
    expect(valueAtPointer(1, stars, 3)).toBe(3)
  })
})

describe('the potential ceiling', () => {
  it('moves with the floor while the potential is fixed', () => {
    expect(withFloor(3, 3, 4)).toEqual({ floor: 4, ceiling: 4 })
    expect(withFloor(3, 3, 2)).toEqual({ floor: 2, ceiling: 2 })
  })

  it('follows the floor when it has not been set', () => {
    expect(withFloor(null, null, 2.5)).toEqual({ floor: 2.5, ceiling: 2.5 })
    expect(withFloor(3, null, 2.5)).toEqual({ floor: 2.5, ceiling: 2.5 })
  })

  it('stays put once set above the floor', () => {
    expect(withFloor(2, 4.5, 3)).toEqual({ floor: 3, ceiling: 4.5 })
    expect(withFloor(2, 4.5, 1)).toEqual({ floor: 1, ceiling: 4.5 })
  })

  it('is pushed up when the floor passes it', () => {
    expect(withFloor(2, 4, 4.5)).toEqual({ floor: 4.5, ceiling: 4.5 })
  })

  it('judges fixed by the drawn stars, so a stored 0–0.5 moves with the floor', () => {
    expect(withFloor(0, 0.5, 2)).toEqual({ floor: 2, ceiling: 2 })
  })

  it('is a range only when the drawn ceiling differs from the drawn floor', () => {
    expect(isRange(2, 4.5)).toBe(true)
    expect(isRange(3, 3)).toBe(false)
    expect(isRange(0, 0.5)).toBe(false)
    expect(isRange(3, null)).toBe(false)
    expect(isRange(null, null)).toBe(false)
  })

  it('opens half a star above the floor, never above 5', () => {
    expect(ceilingOpenedAbove(3)).toBe(3.5)
    expect(ceilingOpenedAbove(5)).toBe(5)
  })
})
