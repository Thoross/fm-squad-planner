// What a star slider does with a key, a pointer position or a new potential
// floor (ADR 0006 §3, as amended by ADR 0016 §7). Pure, so the components only
// wire events to it.
import { displayedStars } from './display.ts'

/**
 * The lowest value a slider sets. A stored 0 is valid data, but it is drawn
 * and read as half a star (`displayedStars`), so a slider that stepped from
 * half a star to 0 would change nothing a reader can see.
 */
export const STAR_MIN = 0.5

export const STAR_MAX = 5

/**
 * How long after a digit a `5` or `.` adds the half (`3` `5` → 3.5). A guess
 * from the prototype, not a measurement (ADR 0006, Consequences).
 */
export const HALF_WINDOW_MS = 800

/** The last digit typed, waiting for a `5` or `.` that would add the half. */
export type PendingDigit = { digit: number; at: number }

export type SliderState = {
  /** `null` while the rating is not set. */
  value: number | null
  min: number
  pending: PendingDigit | null
}

export type SliderChange = { value: number | null; pending: PendingDigit | null }

const clamp = (value: number, min: number) => Math.min(STAR_MAX, Math.max(min, value))

/** A step from `value` by `by`, where empty sits half a star below the minimum. */
function step(value: number | null, min: number, by: number): number | null {
  if (value === null && by < 0) {
    return null
  }
  return clamp((value ?? min - 0.5) + by, min)
}

/**
 * The slider's value after `key`, pressed at `now` ms, or `null` when the
 * slider does not handle the key and the browser should.
 */
export function sliderKey(state: SliderState, key: string, now: number): SliderChange | null {
  const { value, min, pending } = state
  const done = (next: number | null): SliderChange => ({ value: next, pending: null })

  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return done(step(value, min, 0.5))
    case 'ArrowLeft':
    case 'ArrowDown':
      return done(step(value, min, -0.5))
    case 'PageUp':
      return done(step(value, min, 1))
    case 'PageDown':
      return done(step(value, min, -1))
    case 'Home':
      return done(min)
    case 'End':
      return done(STAR_MAX)
  }

  const halfDue = pending !== null && now - pending.at < HALF_WINDOW_MS
  if (halfDue && (key === '5' || key === '.')) {
    return done(clamp(pending.digit + 0.5, min))
  }

  if (/^[0-5]$/.test(key)) {
    const digit = Number(key)
    return { value: clamp(digit, min), pending: { digit, at: now } }
  }
  return null
}

/** A star's horizontal extent on screen, as `getBoundingClientRect` gives it. */
export type StarExtent = { left: number; right: number }

/**
 * The value at horizontal position `x` over the five stars: the left half of
 * a star is that star less a half, the right half and the gap after it are
 * the whole star.
 */
export function valueAtPointer(x: number, stars: readonly StarExtent[], min: number): number {
  let halves = 1
  stars.forEach(({ left, right }, index) => {
    if (x >= left) {
      halves = index * 2 + 1
    }
    if (x >= (left + right) / 2) {
      halves = index * 2 + 2
    }
  })
  return clamp(halves / 2, min)
}

/**
 * The potential after its floor moves to `next`. A fixed potential's ceiling
 * (unset, or equal to the floor) moves with it; a ceiling set above the floor
 * stays put unless the floor passes it, and then it is pushed up.
 */
export function withFloor(
  floor: number | null,
  ceiling: number | null,
  next: number,
): { floor: number; ceiling: number } {
  const fixed = ceiling === null || !isRange(floor, ceiling)
  return { floor: next, ceiling: fixed ? next : Math.max(ceiling, next) }
}

/**
 * Whether a potential is a range, judged on the drawn values as `display.ts`
 * judges it, so a stored 0–0.5 is fixed, as it is drawn.
 */
export function isRange(floor: number | null, ceiling: number | null): boolean {
  return floor !== null && ceiling !== null && displayedStars(ceiling) !== displayedStars(floor)
}

/** Where **+ Add a ceiling** opens the ceiling: half a star above the floor. */
export function ceilingOpenedAbove(floor: number): number {
  return clamp(floor + 0.5, floor)
}
