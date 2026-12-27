import { describe, expect, it } from 'vite-plus/test'
import { freeName } from '#lib/save/free-name.ts'

describe('freeName', () => {
  it.each([
    ['keeps a name nobody has', 'Sam Okafor', ['First career'], 'Sam Okafor'],
    ['keeps a free numbered name', 'Sam Okafor (2)', ['Sam Okafor'], 'Sam Okafor (2)'],
    ['numbers a name in use', 'Sam Okafor', ['Sam Okafor'], 'Sam Okafor (2)'],
    ['skips numbers in use', 'Sam', ['Sam', 'Sam (2)', 'Sam (3)'], 'Sam (4)'],
    ['counts a number on, never nesting', 'Sam (2)', ['Sam', 'Sam (2)'], 'Sam (3)'],
    [
      'takes a number too big to count on as part of the name',
      'Sam (9007199254740992)',
      ['Sam (9007199254740992)'],
      'Sam (9007199254740992) (2)',
    ],
    ['compares trimmed, in any case', ' sam OKAFOR ', ['Sam Okafor'], 'sam OKAFOR (2)'],
  ])('%s', (_, name, taken, expected) => {
    expect(freeName(name, taken)).toBe(expected)
  })
})
