// A conflict's reload (ADR 0014 §8, ADR 0016 §6): what each row does before
// and after, which rows the reload changed, and what changed elsewhere.
import { describe, expect, it } from 'vite-plus/test'
import { propose, type Decisions } from '#lib/import/propose.ts'
import {
  changedElsewhere,
  reloadBanner,
  reloadMarks,
  rowSummary,
  type Reviewed,
} from '#lib/import/reload.ts'
import { fileRows, member, raw, slice } from './testing/club'

const summaries = (rows: ReturnType<typeof fileRows>, club = slice(), decisions: Decisions = {}) =>
  propose(rows, club, decisions).rows.map((r) => rowSummary(r, club))

describe('what a row does', () => {
  it('names an update’s player and each change, or says there are none', () => {
    const club = slice(member('Ann Able', { age: 24 }), member('Bo Best'))
    const rows = fileRows(raw('Ann Able', { age: 25, current_ability_stars: 2.5 }), raw('Bo Best'))

    expect(summaries(rows, club)).toEqual([
      'updates Ann Able: Current ability 3 FT → 2.5 FT, Age 24 → 25',
      'matches Bo Best, no changes',
    ])
  })

  it('says an add is a new player, naming a possible match', () => {
    const club = slice(member('John Smith'))
    const rows = fileRows(raw('New Boy'), raw('Jon Smith'))

    expect(summaries(rows, club)).toEqual([
      'adds a new player',
      'adds a new player, or could be John Smith',
    ])
  })

  it('says why a row needs a decision', () => {
    const club = slice(member('Twin'), member('Twin'), member('Solo'))
    const gone = 'not-in-the-squad'
    const rows = fileRows(raw('Twin'), raw('Solo'), raw('solo'), raw('Lost'))

    expect(
      summaries(rows, club, { 3: { included: true, target: { player_id: gone }, edits: {} } }),
    ).toEqual([
      'needs a decision: 2 players in your squad share the name',
      'needs a decision: another row matches the same player',
      'needs a decision: another row matches the same player',
      'needs a decision: the chosen player was deleted',
    ])
  })

  it('says a rejected or unticked row is not imported', () => {
    const rows = fileRows(raw('Broken', { age: -3 }), raw('Off'))

    expect(summaries(rows, slice(), { 1: { included: false, target: 'auto', edits: {} } })).toEqual(
      ['won’t be imported until fixed', 'isn’t imported'],
    )
  })
})

describe('the rows a reload changed', () => {
  const reviewed = (
    rows: ReturnType<typeof fileRows>,
    club: ReturnType<typeof slice>,
  ): Reviewed => ({
    proposal: propose(rows, club, {}),
    slice: club,
  })

  it('marks each row whose summary changed, keeping what it did before', () => {
    const ann = member('Ann Able', { age: 24 })
    const bo = member('Bo Best')
    const rows = fileRows(raw('Ann Able', { age: 25 }), raw('Bo Best'), raw('Eze'))
    const eze = member('Eze')

    const marks = reloadMarks(
      reviewed(rows, slice(ann, bo)),
      // Elsewhere: Ann's age set to 25, and Eze added.
      reviewed(rows, slice({ ...ann, player: { ...ann.player, age: 25, version: 2 } }, bo, eze)),
    )

    expect([...marks]).toEqual([
      [0, 'updates Ann Able: Age 24 → 25'],
      [2, 'adds a new player'],
    ])
  })

  it('marks nothing when the reload changed no row', () => {
    const club = slice(member('Bo Best'))
    const rows = fileRows(raw('Bo Best'))

    expect(reloadMarks(reviewed(rows, club), reviewed(rows, club)).size).toBe(0)
  })
})

describe('what changed elsewhere', () => {
  const ann = member('Ann Able')
  const bo = member('Bo Best')
  const before = slice(ann, bo)

  it('names a player edited and a player deleted, from the stale and gone rows', () => {
    expect(
      changedElsewhere(
        [
          {
            reason: 'stale',
            entity: 'player',
            id: ann.player.id,
            current: { ...ann.player, name: 'Ann B. Able' },
          },
          { reason: 'gone', entity: 'player', id: bo.player.id },
        ],
        before,
      ),
    ).toBe('Ann B. Able was edited and Bo Best was deleted elsewhere.')
  })

  it('counts what it can’t name', () => {
    expect(
      changedElsewhere(
        [
          { reason: 'gone', entity: 'player', id: 'unknown' },
          { reason: 'gone', entity: 'depth_slot', id: 'x' },
        ],
        before,
      ),
    ).toBe('A player was deleted and 1 other change was made elsewhere.')
    expect(
      changedElsewhere(
        [
          { reason: 'gone', entity: 'depth_slot', id: 'x' },
          { reason: 'gone', entity: 'depth_slot', id: 'y' },
        ],
        before,
      ),
    ).toBe('2 other changes were made elsewhere.')
  })

  it('falls back to the save itself when no row is named', () => {
    expect(changedElsewhere([], before)).toBe('Your save changed elsewhere.')
  })
})

describe('the reload banner', () => {
  it('counts down the rows left to check', () => {
    expect(reloadBanner('Bo Best was deleted elsewhere.', 2)).toBe(
      'Bo Best was deleted elsewhere. The review now reads against the save as it is: 2 rows changed by the reload to check.',
    )
    expect(reloadBanner('Bo Best was deleted elsewhere.', 1)).toBe(
      'Bo Best was deleted elsewhere. The review now reads against the save as it is: 1 row changed by the reload to check.',
    )
    expect(reloadBanner('Bo Best was deleted elsewhere.', 0)).toBe(
      'Bo Best was deleted elsewhere. Every changed row has been checked. Import again when ready.',
    )
  })
})
