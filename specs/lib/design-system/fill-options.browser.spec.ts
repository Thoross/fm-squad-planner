import { expect, it } from 'vitest'
import { fillOptions } from '#lib/design-system/fill-options.ts'

it('replaces the options with one per value, labelled by it', () => {
  const select = document.createElement('select')
  select.append(new Option('stale'))

  fillOptions(['FM26', 'FM27'])(select)

  expect([...select.options].map((o) => [o.value, o.label])).toEqual([
    ['FM26', 'FM26'],
    ['FM27', 'FM27'],
  ])
})
