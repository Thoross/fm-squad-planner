import { describe, expect, it } from 'vite-plus/test'
import { editedAgo, retryWhen } from '#lib/save/when.ts'

const NOW = Date.parse('2026-12-26T12:00:00Z')
const before = (seconds: number) => new Date(NOW - seconds * 1000).toISOString()
const DAY = 86_400

describe('editedAgo', () => {
  it.each([
    [-30, 'Edited just now'],
    [59, 'Edited just now'],
    [60, 'Edited 1 minute ago'],
    [2 * 3600 + 3599, 'Edited 2 hours ago'],
    [3 * DAY, 'Edited 3 days ago'],
    [35 * DAY - 1, 'Edited 1 month ago'],
    [21 * DAY, 'Edited 3 weeks ago'],
    [155 * DAY, 'Edited 5 months ago'],
    [800 * DAY, 'Edited 2 years ago'],
  ])('reads %i seconds as "%s"', (seconds, words) => {
    expect(editedAgo(before(seconds), NOW)).toBe(words)
  })

  it('measures from now', () => {
    expect(editedAgo(new Date().toISOString())).toBe('Edited just now')
  })
})

describe('retryWhen', () => {
  it.each([
    [undefined, 'later'],
    [20, 'in 1 minute'],
    [61, 'in 2 minutes'],
    [3601, 'in 2 hours'],
  ])('reads %s seconds as "%s"', (seconds, words) => {
    expect(retryWhen(seconds)).toBe(words)
  })
})
