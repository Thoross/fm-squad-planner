import { expect, expectTypeOf, it } from 'vite-plus/test'
import { pipe } from '../src/utils.js'

it('preserves the argument when there are no stages', () => {
  const value = { name: 'Alex' } as const
  const result = pipe()(value)

  expect(result).toBe(value)
  expectTypeOf(result).toEqualTypeOf<typeof value>()
})

it('infers each stage from the preceding one and runs them in order', () => {
  const format = pipe(
    (value: number) => String(value),
    (text) => text.length,
    (length) => length > 1,
    (hasMultipleDigits) => ({ hasMultipleDigits }),
  )

  expect(format(12)).toEqual({ hasMultipleDigits: true })
  expectTypeOf(format).toEqualTypeOf<(value: number) => { hasMultipleDigits: boolean }>()

  // @ts-expect-error The second stage must accept a string.
  pipe(
    (value: number) => String(value),
    (value: number) => value + 1,
  )
})

it('preserves the final return type in longer pipelines', () => {
  const format = pipe(
    (value: number) => String(value),
    (text: string) => text.length,
    (length: number) => length > 1,
    (hasMultipleDigits: boolean) => ({ hasMultipleDigits }),
    (result: { hasMultipleDigits: boolean }) => (result.hasMultipleDigits ? 'many' : 'one'),
  )

  expect(format(12)).toBe('many')
  expectTypeOf(format).toEqualTypeOf<(value: number) => 'many' | 'one'>()
})

it('accepts an array of stages that preserve one type', () => {
  const stages: ((value: number) => number)[] = [(value) => value + 1, (value) => value * 2]

  expect(pipe(...stages)(2)).toBe(6)
})
