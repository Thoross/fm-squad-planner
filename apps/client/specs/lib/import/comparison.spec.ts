// The comparison an exception is resolved in (ADR 0016 §2), and the one
// select that changes a resolved row's target (§3). Both are plain data built
// from the proposal and the club slice, so the answers are tested here and
// the component only draws them.
import { describe, expect, it } from 'vite-plus/test'
import {
  comparisonOf,
  importsAsOf,
  whyOf,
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

/** Each line as `label: age nation positions ca potential contract`, with `*` on values that match. */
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
      'This row: 25 | England | D (C) | 3 FT | 3–4 | —',
      'Josh Nichols: 19 | *England | *D (C) | *3 FT | *3–4 | *—',
      'Josh Nichols: 30 | *England | ST (C) | *3 FT | *3–4 | *—',
    ])
    expect(comparison.lines[0]!.answers).toEqual([])
    expect(comparison.lines[1]!.answers).toEqual([
      {
        label: 'This one',
        decisions: [{ index: 0, change: { target: { player_id: eng.player.id } } }],
      },
    ])
    expect(comparison.answers).toEqual([
      {
        label: 'Neither: add as a new player',
        decisions: [{ index: 0, change: { target: 'new' } }],
      },
    ])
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
      'Solo Guy: — | — | D (C) | 3 FT | 3–4 | —',
      'File row 1: *— | *— | *D (C) | *3 FT | *3–4 | *—',
      'File row 3 (this one): 20 | *— | *D (C) | *3 FT | *3–4 | *—',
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
      'This row: — | — | D (C) | 3 FT | 3–4 | —',
      'John Smith: *— | *— | *D (C) | *3 FT | *3–4 | *—',
    ])
    expect(comparison.lines[1]!.answers).toEqual([
      {
        label: 'Same player',
        decisions: [{ index: 0, change: { target: { player_id: john.player.id } } }],
      },
    ])
    expect(comparison.answers).toEqual([
      {
        label: 'No, add as a new player',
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
      'This row: — | — | D (C) | 3 FT | 3–4 | —',
      'Ann Able, your choice (deleted) (struck): 30 | *— | *D (C) | *3 FT | *3–4 | *—',
      'Ann Able: 22 | *— | *D (C) | *3 FT | *3–4 | *—',
    ])
    expect(labels(comparison.lines[2]!.answers)).toEqual(['This one'])
    expect(comparison.answers).toEqual([
      {
        label: 'No, add as a new player',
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
    expect(comparison.lines.map((l) => l.label)).toEqual(['This row', 'Ann Able', 'Ann Able'])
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

    expect([first!.cells[3], second!.cells[3]]).toMatchObject([
      { text: '3 Y', same: false, rating: { kind: 'current_ability', stars: 3, scale: 'youth' } },
      { text: '3 FT', same: true },
    ])
  })

  it('shows potential as stars and the contract as FM writes the date', () => {
    const ann = member('Ann Able', { contract_expiry: '2027-05-31' })
    const { compare } = setup(
      fileRows(raw('Ann Able', { contract_expiry: '2027-05-31' })),
      slice(ann, member('Ann Able')),
    )

    const [, first] = compare(0)!.lines

    expect(first!.cells[4]).toMatchObject({
      text: '3–4',
      rating: { kind: 'potential_ability', floor: 3, ceiling: 4 },
    })
    expect(first!.cells[5]).toEqual({ text: '31/5/2027', same: true })
  })
})

describe('why a row needs you', () => {
  const why = (rows: FileRow[], club: ClubSlice, decisions: Decisions = {}) =>
    propose(rows, club, decisions).rows.map((r) => whyOf(r, club))

  it('says what each exception is, and nothing for a row that needs no answer', () => {
    expect(
      why(
        fileRows(raw('Jon Smith'), raw('Twin'), raw('Solo Guy'), raw('solo guy'), raw('Zed')),
        slice(member('John Smith'), member('Twin'), member('Twin'), member('Solo Guy')),
      ),
    ).toEqual([
      'Nobody in your squad is called Jon Smith, but John Smith is close. Until you answer, this row adds a new player.',
      'Two players in your squad are called Twin, so the import can’t guess, and nothing imports until you pick one, add a new player, or untick the row.',
      'Another row in this file matches the same player. Untick it to leave it out.',
      'Another row in this file matches the same player. Untick it to leave it out.',
      null,
    ])
  })

  it('writes ten or more players as a numeral', () => {
    const twins = Array.from({ length: 10 }, () => member('Twin'))
    expect(why(fileRows(raw('Twin')), slice(...twins))).toEqual([
      '10 players in your squad are called Twin, so the import can’t guess, and nothing imports until you pick one, add a new player, or untick the row.',
    ])
  })

  it('says nothing for an unticked row', () => {
    expect(
      why(fileRows(raw('Twin')), slice(member('Twin'), member('Twin')), {
        0: { ...UNDECIDED, included: false },
      }),
    ).toEqual([null])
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
      { kind: 'resolved', name: 'a new player', how: 'no one in your squad has this name' },
      { kind: 'resolved', name: 'Bob Baker', how: 'your choice' },
      { kind: 'undecided' },
      { kind: 'undecided' },
      { kind: 'resolved', name: 'a new player', how: 'your choice' },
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
