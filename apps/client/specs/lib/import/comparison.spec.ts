// The comparison an exception is resolved in (ADR 0016 §2), and the one
// select that changes a resolved row's target (§3). Both are plain data built
// from the proposal and the club slice, so the answers are tested here and
// the component only draws them.
import { describe, expect, it } from 'vite-plus/test'
import {
  comparisonOf,
  importsAsOf,
  targetKey,
  targetOptions,
  type Answer,
  type Comparison,
} from '#lib/import/comparison.ts'
import { UNDECIDED, propose, type Decisions, type ProposedRow } from '#lib/import/propose.ts'
import type { FileRow } from '#lib/import/decode.ts'
import type { ClubSlice } from '#lib/import/propose.ts'
import { fileRows, member, raw, slice } from './testing/club'

function setup(rows: FileRow[], club: ClubSlice, decisions: Decisions = {}) {
  const proposal = propose(rows, club, decisions)
  return {
    proposal,
    compare: (index: number) =>
      comparisonOf(proposal.rows[index]!, proposal, club, decisions, new Map()),
  }
}

/** Each line as `label: name age nation positions ca potential`, with `*` on values that match. */
const linesOf = (comparison: Comparison) =>
  comparison.lines.map(
    (line) =>
      `${line.label}${line.struck ? ' (struck)' : ''}: ${line.cells
        .map((c) => `${c.same ? '*' : ''}${c.text}`)
        .join(' | ')}`,
  )
const labels = (answers: readonly Answer[]) => answers.map((a) => a.label)

describe('the comparison', () => {
  it('sets a several row against each candidate, with This one on each', () => {
    const eng = member('Josh Nichols', { age: 19, nationality: 'GB-ENG' })
    const old = member('Josh Nichols', { age: 30, nationality: 'GB-ENG' }, ['ST'])
    const { compare } = setup(
      fileRows(raw('Josh Nichols', { age: 25, nationality: 'GB-ENG' })),
      slice(eng, old),
    )

    const comparison = compare(0)!

    expect(comparison.caption).toBe(
      'One row in your file, 2 players in your squad. Which one is it?',
    )
    expect(linesOf(comparison)).toEqual([
      'In the file: Josh Nichols | 25 | England | D (C) | 3 FT | 3–4',
      'Squad player 1: *Josh Nichols | 19 | *England | *D (C) | *3 FT | *3–4',
      'Squad player 2: *Josh Nichols | 30 | *England | ST (C) | *3 FT | *3–4',
    ])
    expect(comparison.lines[0]!.answers).toEqual([])
    expect(comparison.lines[1]!.answers).toEqual([
      {
        label: 'This one',
        decisions: [{ index: 0, change: { target: { player_id: eng.player.id } } }],
      },
    ])
    expect(comparison.answers).toEqual([])
  })

  it('sets colliding rows against the one player, with Use this row and Add as new on each', () => {
    const solo = member('Solo Guy')
    const { compare } = setup(
      fileRows(raw('Solo Guy'), raw('New Boy'), raw('solo guy', { age: 20 })),
      slice(solo),
    )

    const comparison = compare(2)!

    expect(comparison.caption).toBe(
      '2 rows in your file, 1 player in your squad. Which row is them?',
    )
    expect(linesOf(comparison)).toEqual([
      'In your squad: Solo Guy | — | — | D (C) | 3 FT | 3–4',
      'File row 1: *Solo Guy | *— | *— | *D (C) | *3 FT | *3–4',
      'File row 3 (this one): *solo guy | 20 | *— | *D (C) | *3 FT | *3–4',
    ])
    expect(comparison.lines[1]!.answers).toEqual([
      { label: 'Use this row', decisions: [{ index: 2, change: { included: false } }] },
      { label: 'Add as new', decisions: [{ index: 0, change: { target: 'new' } }] },
    ])
    expect(labels(comparison.lines[2]!.answers)).toEqual(['Use this row', 'Add as new'])
  })

  it('sets a possible match against the near-miss player, answered same or different', () => {
    const john = member('John Smith')
    const { compare } = setup(fileRows(raw('Jon Smith')), slice(john))

    const comparison = compare(0)!

    expect(comparison.caption).toBe(
      'This looks new, but the name is close to someone in your squad. Same player?',
    )
    expect(linesOf(comparison)).toEqual([
      'In the file: Jon Smith | — | — | D (C) | 3 FT | 3–4',
      'In your squad: John Smith | *— | *— | *D (C) | *3 FT | *3–4',
    ])
    expect(comparison.lines[1]!.answers).toEqual([
      {
        label: 'Same player — update them',
        decisions: [{ index: 0, change: { target: { player_id: john.player.id } } }],
      },
    ])
    expect(comparison.answers).toEqual([
      {
        label: 'No — a different player, add them',
        decisions: [{ index: 0, change: { target: 'new' } }],
      },
    ])
  })

  it('sets a target_gone row against the struck choice and those still sharing the name', () => {
    const gone = member('Ann Able', { age: 30 })
    const other = member('Ann Able', { age: 22 })
    const decisions = { 0: { ...UNDECIDED, target: { player_id: gone.player.id } } }
    const proposal = propose(fileRows(raw('Ann Able')), slice(other), decisions)

    const comparison = comparisonOf(
      proposal.rows[0]!,
      proposal,
      slice(other),
      decisions,
      new Map([[gone.player.id, gone]]),
    )!

    expect(comparison.caption).toBe(
      'The player you chose has been deleted. Is it this one instead?',
    )
    expect(linesOf(comparison)).toEqual([
      'In the file: Ann Able | — | — | D (C) | 3 FT | 3–4',
      'You chose (deleted) (struck): *Ann Able | 30 | *— | *D (C) | *3 FT | *3–4',
      'Squad player 1: *Ann Able | 22 | *— | *D (C) | *3 FT | *3–4',
    ])
    expect(labels(comparison.lines[2]!.answers)).toEqual(['This one'])
    expect(comparison.answers).toEqual([
      {
        label: 'No — a different player, add them',
        decisions: [{ index: 0, change: { target: 'new' } }],
      },
      {
        label: 'Keep them deleted — don’t import this row',
        decisions: [{ index: 0, change: { included: false } }],
      },
    ])
  })

  it('asks which of several is meant, with no struck line when the gone player was never seen', () => {
    const decisions = { 0: { ...UNDECIDED, target: { player_id: 'gone' } } }
    const { compare } = setup(
      fileRows(raw('Ann Able')),
      slice(member('Ann Able'), member('Ann Able')),
      decisions,
    )

    const comparison = compare(0)!

    expect(comparison.caption).toBe(
      'The player you chose has been deleted. Is it one of these instead?',
    )
    expect(comparison.lines.map((l) => l.label)).toEqual([
      'In the file',
      'Squad player 1',
      'Squad player 2',
    ])
  })

  it('offers only add or keep deleted when nobody shares a gone target’s name', () => {
    const decisions = { 0: { ...UNDECIDED, target: { player_id: 'gone' } } }
    const { compare } = setup(fileRows(raw('Ann Able')), slice(), decisions)

    const comparison = compare(0)!

    expect(comparison.caption).toBe(
      'The player you chose has been deleted, and nobody else in your squad has this name.',
    )
    expect(comparison.lines).toEqual([])
    expect(labels(comparison.answers)).toEqual([
      'Add them as a new player',
      'Keep them deleted — don’t import this row',
    ])
  })

  it('is absent for a resolved row, a plain add and an unticked row', () => {
    const { compare } = setup(
      fileRows(raw('Ann Able'), raw('Bob Baker'), raw('Jon Smith')),
      slice(member('Ann Able'), member('John Smith')),
      { 2: { ...UNDECIDED, included: false } },
    )

    expect([compare(0), compare(1), compare(2)]).toEqual([null, null, null])
  })
})

describe('the comparison’s bold', () => {
  it('matches current ability as one field, so a scale flip is not the same', () => {
    const youth = member('Twin', { current_ability_scale: 'youth' })
    const { compare } = setup(fileRows(raw('Twin')), slice(youth, member('Twin')))

    const [, first, second] = compare(0)!.lines

    expect([first!.cells[4], second!.cells[4]]).toEqual([
      { text: '3 Y', same: false },
      { text: '3 FT', same: true },
    ])
  })
})

describe('Imports as', () => {
  const read = (rows: FileRow[], club: ClubSlice, decisions: Decisions = {}) => {
    const proposal = propose(rows, club, decisions)
    return proposal.rows.map((r: ProposedRow) => importsAsOf(r, club))
  }

  it('names the target and how it got there, or says undecided', () => {
    const ann = member('Ann Able')
    const bob = member('Bob Baker')

    expect(
      read(
        fileRows(
          raw('Ann Able'),
          raw('Zed'),
          raw('Carl'),
          raw('Jon Smith'),
          raw('Twin'),
          raw('Ann Able'),
        ),
        slice(ann, bob, member('John Smith'), member('Twin'), member('Twin')),
        {
          2: { ...UNDECIDED, target: { player_id: bob.player.id } },
          5: { ...UNDECIDED, target: 'new' },
        },
      ),
    ).toEqual([
      { kind: 'resolved', name: 'Ann Able', how: 'matched by name' },
      { kind: 'resolved', name: 'New player', how: 'no match in your squad' },
      { kind: 'resolved', name: 'Bob Baker', how: 'your choice' },
      { kind: 'undecided' },
      { kind: 'undecided' },
      { kind: 'resolved', name: 'New player', how: 'your choice' },
    ])
  })

  it('has nothing to say for a rejected or unticked row', () => {
    expect(
      read(fileRows(raw('Broken', { age: -3 }), raw('Ann Able')), slice(), {
        1: { ...UNDECIDED, included: false },
      }),
    ).toEqual([{ kind: 'none' }, { kind: 'none' }])
  })
})

describe('the target select', () => {
  it('offers Match by name, every squad player with candidates first, then Add as a new player', () => {
    const ann = member('Ann Able', { age: 24, nationality: 'FR' }, ['DC', 'DM'])
    const bob = member('Bob Baker')
    const twin = member('Twin')
    const club = slice(bob, twin, ann)
    const rows = fileRows(raw('ann able'), raw('Bob Baker'))
    const proposal = propose(rows, club, {})

    const options = targetOptions(proposal.rows[0]!, proposal, club)

    expect(options.map((o) => [o.key, o.label, o.detail])).toEqual([
      ['auto', 'Match by name', 'Ann Able'],
      [ann.player.id, 'Ann Able', 'shares the name · 24 · France · D (C), DM'],
      [bob.player.id, 'Bob Baker', '— · — · D (C) · row 2 already updates them'],
      [twin.player.id, 'Twin', '— · — · D (C)'],
      ['new', 'Add as a new player', undefined],
    ])
  })

  it('notes a player two colliding rows land on', () => {
    const solo = member('Solo Guy')
    const club = slice(solo)
    const proposal = propose(fileRows(raw('Solo Guy'), raw('solo guy'), raw('Zed')), club, {})

    expect(targetOptions(proposal.rows[2]!, proposal, club)[1]).toMatchObject({
      key: solo.player.id,
      detail: '— · — · D (C) · row 1 already updates them',
    })
  })

  it('notes the first of several rows on one player, and says when several share the name', () => {
    const solo = member('Solo Guy')
    const club = slice(solo, member('Twin'), member('Twin'))
    const proposal = propose(
      fileRows(raw('Solo Guy'), raw('solo guy'), raw('Brand New'), raw('Twin', { age: 40 })),
      club,
      {},
    )

    const options = targetOptions(proposal.rows[3]!, proposal, club)

    expect(options[0]).toMatchObject({ detail: '2 players share this name' })
    expect(options.find((o) => o.key === solo.player.id)!.detail).toContain(
      'row 1 already updates them',
    )
  })

  it('says Match by name adds when nobody has the name', () => {
    const club = slice(member('Bob Baker'))
    const proposal = propose(fileRows(raw('Zed')), club, { 0: { ...UNDECIDED, target: 'new' } })

    expect(targetOptions(proposal.rows[0]!, proposal, club)[0]).toMatchObject({
      key: 'auto',
      detail: 'nobody in your squad has this name: adds',
    })
  })

  it('reads and writes the decision’s target as a key', () => {
    expect(targetKey('auto')).toBe('auto')
    expect(targetKey('new')).toBe('new')
    expect(targetKey({ player_id: 'p' })).toBe('p')
  })
})
