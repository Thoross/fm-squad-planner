import { describe, expect, it } from 'vite-plus/test'
import { bulkActions } from '#lib/import/bulk.ts'
import { UNDECIDED, propose, type Decisions } from '#lib/import/propose.ts'
import { fileRows, member, raw, slice } from './testing/club'

const LUKE = member('Luke Owen')
const SQUAD = slice(member('Twin'), member('Twin'), member('Solo Guy'), LUKE)
/** Two rows on one player, a shared name, a near miss and two rejected rows. */
const ROWS = fileRows(
  raw('Solo Guy'),
  raw('solo guy'),
  raw('Twin'),
  raw('Luc Owen'),
  raw('Broken', { age: -3 }),
  raw('Bust', { age: -3 }),
)
const actions = (decisions: Decisions = {}, rows = ROWS) =>
  bulkActions(propose(rows, SQUAD, decisions).rows, decisions).flat()

describe('Resolve all…', () => {
  it('answers each kind of unanswered row as its single-row answer would', () => {
    const target = (index: number, to: unknown) => ({ index, change: { target: to } })
    const leaveOut = (index: number) => ({ index, change: { included: false } })

    expect(actions().map(({ label, decisions }) => [label, decisions])).toEqual([
      [
        'Add every ambiguous row as a new player',
        [target(0, 'new'), target(1, 'new'), target(2, 'new')],
      ],
      ['Leave out every ambiguous row', [leaveOut(0), leaveOut(1), leaveOut(2)]],
      ['Use every possible match', [target(3, { player_id: LUKE.player.id })]],
      ['Add every possible match as new', [target(3, 'new')]],
      ['Leave out every row that won’t import', [leaveOut(4), leaveOut(5)]],
    ])
  })

  it('says what it did, naming the rows', () => {
    expect(actions().map((a) => a.done)).toEqual([
      'Added 3 ambiguous rows as new players: Solo Guy, solo guy, Twin.',
      'Left out 3 ambiguous rows: Solo Guy, solo guy, Twin.',
      'Matched 1 row to your squad: Luc Owen.',
      'Added 1 possible match as new: Luc Owen.',
      'Left out 2 rows that won’t import: Broken, Bust.',
    ])
    const one = actions({}, fileRows(raw('Twin'), raw('Broken', { age: -3 })))
    expect(one[0]!.done).toBe('Added 1 ambiguous row as a new player: Twin.')
    expect(one[1]!.done).toBe('Left out 1 ambiguous row: Twin.')
    expect(one[4]!.done).toBe('Left out 1 row that won’t import: Broken.')
    const two = actions({}, fileRows(raw('Luc Owen'), raw('Luk Owen')))
    expect(two[2]!.done).toBe('Matched 2 rows to your squad: Luc Owen, Luk Owen.')
    expect(two[3]!.done).toBe('Added 2 possible matches as new: Luc Owen, Luk Owen.')
  })

  it('leaves rows already answered alone', () => {
    const answered = actions({
      0: { ...UNDECIDED, target: 'new' },
      2: { ...UNDECIDED, included: false },
      3: { ...UNDECIDED, target: 'new' },
      4: { ...UNDECIDED, included: false },
    })

    // With row 0 a new player, row 1 is the only one left on Solo Guy.
    expect(answered.map((a) => a.decisions.map((d) => d.index))).toEqual([[], [], [], [], [5]])
  })

  it('leaves a player chosen by hand alone when another row lands on them too', () => {
    const rows = fileRows(raw('Luke Owen'), raw('Luc Owen'))
    const chosen = { 1: { ...UNDECIDED, target: { player_id: LUKE.player.id } } }
    expect(propose(rows, SQUAD, chosen).rows.map((r) => r.group)).toEqual([
      'ambiguous',
      'ambiguous',
    ])

    const [addNew, leaveOut] = actions(chosen, rows)

    expect(addNew!.decisions.map((d) => d.index)).toEqual([0])
    expect(leaveOut!.decisions.map((d) => d.index)).toEqual([0])
  })

  it('still answers a row whose chosen player was deleted', () => {
    const rows = fileRows(raw('Luc Owen'))
    const gone = { 0: { ...UNDECIDED, target: { player_id: 'deleted' } } }

    expect(actions(gone, rows)[0]!.decisions.map((d) => d.index)).toEqual([0])
  })

  it('leaves two rows on one possible match ambiguous, not both imported', () => {
    const rows = fileRows(raw('Luc Owen'), raw('Luk Owen'))
    const decisions = Object.fromEntries(
      actions({}, rows)[2]!.decisions.map((d) => [d.index, { ...UNDECIDED, ...d.change }]),
    )

    expect(propose(rows, SQUAD, decisions).rows.map((r) => r.group)).toEqual([
      'ambiguous',
      'ambiguous',
    ])
  })
})
