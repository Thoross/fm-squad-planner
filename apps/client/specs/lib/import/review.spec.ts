import { describe, expect, it } from 'vite-plus/test'
import { REVIEW_TABS, reviewSummary, startAgainText } from '#lib/import/review.ts'
import { UNDECIDED, type ProposedRow } from '#lib/import/propose.ts'

const row = (fields: Record<string, unknown>) =>
  ({ index: 0, name: 'X', raw: {}, row: null, included: true, ...fields }) as ProposedRow

describe('the review’s tabs', () => {
  const ROWS = [
    row({ group: 'update', diff: [{}] }),
    row({ group: 'update', diff: [] }),
    row({ group: 'add', possible_match: null }),
    row({ group: 'ambiguous', reason: 'several', candidates: ['a', 'b'] }),
    row({ group: 'rejected', rejections: [] }),
    row({ group: 'update', diff: [{}], included: false }),
  ]
  const countOn = (key: string, needsYou: (r: ProposedRow) => boolean = () => false) =>
    ROWS.filter((r) => REVIEW_TABS.find((t) => t.key === key)!.shows(r, needsYou(r))).length

  it('counts each group as the import notice does, an unticked row as not imported', () => {
    expect(REVIEW_TABS.map((t) => t.label)).toEqual([
      'All',
      'Needs you',
      'Updates',
      'Adds',
      'Unchanged',
      'Not imported',
    ])
    expect(countOn('all')).toBe(6)
    expect(countOn('updates')).toBe(1)
    expect(countOn('adds')).toBe(1)
    expect(countOn('unchanged')).toBe(1)
    expect(countOn('not-imported')).toBe(2)
  })

  it('shows under Needs you whatever the review says needs a decision', () => {
    expect(countOn('needs', (r) => r.group === 'ambiguous' || r.group === 'rejected')).toBe(2)
  })
})

describe('the footer’s summary', () => {
  it('counts blockers and optional reviews, leaving out a kind there’s none of', () => {
    expect(reviewSummary(1, 2)).toBe('1 blocker · 2 optional reviews')
    expect(reviewSummary(2, 1)).toBe('2 blockers · 1 optional review')
    expect(reviewSummary(0, 1)).toBe('1 optional review')
    expect(reviewSummary(3, 0)).toBe('3 blockers')
    expect(reviewSummary(0, 0)).toBeNull()
  })
})

describe('Start again?', () => {
  it('says what starting again drops: rows answered and values changed', () => {
    expect(
      startAgainText({
        0: { ...UNDECIDED, target: 'new' },
        1: { ...UNDECIDED, included: false },
        2: { ...UNDECIDED, edits: { hierarchy: 'influential' } },
      }),
    ).toBe(
      'Nothing from this file has been imported yet. Starting again drops this review, including the 2 rows you’ve answered and the 1 value you changed, and takes you back to pick or paste a file.',
    )
  })

  it('names only what there is', () => {
    expect(startAgainText({ 4: { ...UNDECIDED, target: { player_id: 'p' } } })).toBe(
      'Nothing from this file has been imported yet. Starting again drops this review, including the 1 row you’ve answered, and takes you back to pick or paste a file.',
    )
    // Ticked again, nothing changed: not an answer.
    expect(startAgainText({ 0: UNDECIDED })).toBe(
      'Nothing from this file has been imported yet. Starting again drops this review and takes you back to pick or paste a file.',
    )
  })
})
