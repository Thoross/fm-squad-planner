/**
 * The rejection shape — one shape for the local review screen and the API
 * error body, so the client never grows two code paths for one failure.
 */
import { describe, expect, it } from 'vite-plus/test'
import { formatRejection, formatRejections, rejection, rejectionsFor } from '../src/rejection.js'
import { validateRecords } from '../src/validation/index.js'
import { ids } from './fixtures/save.js'

const player = {
  id: ids.keeper,
  club_id: ids.club,
  name: 'A. Keeper',
  current_ability_stars: 3,
  current_ability_scale: 'first_team',
  potential_floor: 3,
  potential_ceiling: 4,
}

describe('a rejection names the row a user recognises', () => {
  it('carries the entity, the id, the label and the index', () => {
    const { rejections } = validateRecords('player', [
      { ...player, id: ids.defender, name: 'B. Broken', potential_ceiling: 1 },
    ])
    const [first] = rejections
    expect(first?.entity).toBe('player')
    expect(first?.id).toBe(ids.defender)
    expect(first?.label).toBe('B. Broken')
    expect(first?.index).toBe(0)
    expect(first?.rule).toBe('shape')
  })

  it('reads as a line a review screen can show unchanged', () => {
    const { rejections } = validateRecords('player', [
      { ...player, name: 'B. Broken', current_ability_stars: 3.3 },
    ])
    expect(formatRejection(rejections[0]!)).toBe(
      'B. Broken — current_ability_stars: Stars go in half steps — 3 or 3.5, not 3.2.',
    )
  })

  it('falls back to a row number when the row has no usable label', () => {
    const { rejections } = validateRecords('depth_slot', [
      { id: ids.slot, formation_position_id: ids.position, player_id: ids.keeper, rank: 0 },
    ])
    expect(formatRejection(rejections[0]!)).toMatch(/^row 1 — rank: /u)
  })
})

describe('the summary groups by entity and counts rows, not issues', () => {
  it('counts rows by label or index when ids are absent and prints unlocated issues plainly', () => {
    const named = { entity: 'player', label: 'Alex' } as const
    const indexed = { entity: 'player', index: 1 } as const
    const unlocated = rejection({ entity: 'player' }, 'shape', 'The row is missing.')
    const summary = formatRejections([
      rejection(named, 'shape', 'First issue.'),
      rejection(named, 'shape', 'Second issue.'),
      rejection(indexed, 'shape', 'Third issue.'),
      rejection(indexed, 'shape', 'Fourth issue.'),
      unlocated,
    ])
    expect(summary).toBe(
      [
        '3 players rejected:',
        '  - Alex — First issue.',
        '  - Alex — Second issue.',
        '  - row 2 — Third issue.',
        '  - row 2 — Fourth issue.',
        '  - The row is missing.',
      ].join('\n'),
    )
  })

  it('counts two bad fields on one player as one rejected player', () => {
    const { rejections } = validateRecords('player', [
      { ...player, name: '   ', current_ability_stars: 7 },
    ])
    const summary = formatRejections(rejections)
    expect(summary).toMatch(/^1 player rejected:/u)
    expect(summary.split('\n').length).toBeGreaterThan(2)
  })

  it('pluralises and keeps entities in separate sections', () => {
    const players = validateRecords('player', [
      { ...player, id: ids.keeper, name: 'One', current_ability_stars: 7 },
      { ...player, id: ids.defender, name: 'Two', current_ability_stars: 9 },
    ])
    const seasons = validateRecords('season', [
      { id: ids.season, club_id: ids.club, label: '', start_date: 'nope', end_date: 'nope' },
    ])
    const summary = formatRejections([...players.rejections, ...seasons.rejections])
    expect(summary).toContain('2 players rejected:')
    expect(summary).toContain('1 season rejected:')
  })

  it('is empty for no rejections, so a caller needs no special case', () => {
    expect(formatRejections([])).toBe('')
  })
})

describe('a per-row display can ask for one record’s rejections', () => {
  it('filters by entity and id', () => {
    const { rejections } = validateRecords('player', [
      { ...player, id: ids.keeper, name: 'One', current_ability_stars: 7 },
      { ...player, id: ids.defender, name: 'Two', current_ability_stars: 9 },
    ])
    expect(rejectionsFor(rejections, 'player', ids.defender)).toHaveLength(1)
    expect(rejectionsFor(rejections, 'player', ids.defender)[0]?.label).toBe('Two')
    expect(rejectionsFor(rejections, 'season', ids.defender)).toHaveLength(0)
  })
})
