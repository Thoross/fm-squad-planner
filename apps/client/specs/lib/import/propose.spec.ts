// The import's proposal (ADR 0014 §§2–4, 9; server ADR 0008 §§6–7): matching
// by normalised name with nationality then age breaking ties, the four groups,
// the diff of only what changes, and the user's decisions over all of it.
import { describe, expect, it } from 'vite-plus/test'
import {
  FIELD_LABELS,
  UNDECIDED,
  badgeOf,
  clubSlice,
  keepEdit,
  propose,
  valueText,
  type FieldChange,
  type ProposedRow,
} from '#lib/import/propose.ts'
import { fileRows, member, raw, slice } from './testing/club'
import { newSave } from '#specs/fixtures/newSave.ts'

describe('matching a row to the squad', () => {
  it('updates the one player who shares the normalised name', () => {
    const jose = member('José Gómez')

    const [row] = propose(fileRows(raw('jose  GOMEZ')), slice(jose), {}).rows

    expect(row).toMatchObject({ group: 'update', player_id: jose.player.id, via: 'match' })
  })

  it('adds a row nobody shares a name with, never matching fuzzily', () => {
    const john = member('John Smith')

    const [row] = propose(fileRows(raw('Jon Smith')), slice(john), {}).rows

    expect(row).toMatchObject({ group: 'add', via: 'match', possible_match: john.player.id })
  })

  it('breaks a tie by nationality', () => {
    const eng = member('Josh Nichols', { nationality: 'GB-ENG' })
    const wal = member('Josh Nichols', { nationality: 'GB-WLS' })

    const [row] = propose(
      fileRows(raw('Josh Nichols', { nationality: 'GB-WLS' })),
      slice(eng, wal),
      {},
    ).rows

    expect(row).toMatchObject({ group: 'update', player_id: wal.player.id })
  })

  it('then by age, taking a player a year younger after an Advance Season', () => {
    const young = member('Josh Nichols', { nationality: 'GB-ENG', age: 19 })
    const old = member('Josh Nichols', { nationality: 'GB-ENG', age: 30 })

    const rows = propose(
      fileRows(raw('Josh Nichols', { age: 20 }), raw('Josh Nichols', { age: 30 })),
      slice(young, old),
      {},
    ).rows

    expect(rows[0]).toMatchObject({ group: 'update', player_id: young.player.id })
    expect(rows[1]).toMatchObject({ group: 'update', player_id: old.player.id })
  })

  it('skips a tie-break that would leave nobody', () => {
    const a = member('Josh Nichols', { nationality: 'GB-ENG', age: 19 })
    const b = member('Josh Nichols', { nationality: 'GB-ENG', age: 30 })

    const [row] = propose(
      fileRows(raw('Josh Nichols', { nationality: 'FR', age: 31 })),
      slice(a, b),
      {},
    ).rows

    expect(row).toMatchObject({ group: 'update', player_id: b.player.id })
  })

  it('is ambiguous when the tie-breaks leave several', () => {
    const a = member('Josh Nichols')
    const b = member('Josh Nichols')

    const [row] = propose(fileRows(raw('Josh Nichols')), slice(a, b), {}).rows

    expect(row).toMatchObject({
      group: 'ambiguous',
      reason: 'several',
      candidates: [a.player.id, b.player.id],
    })
  })

  it('makes both rows ambiguous when two land on one player', () => {
    const eze = member('Eberechi Eze')

    const rows = propose(fileRows(raw('Eberechi Eze'), raw('eberechi eze')), slice(eze), {}).rows

    for (const row of rows) {
      expect(row).toMatchObject({
        group: 'ambiguous',
        reason: 'collision',
        candidates: [eze.player.id],
      })
    }
  })

  it('lets unticking one of two colliding rows unblock the other', () => {
    const eze = member('Eberechi Eze')

    const rows = propose(fileRows(raw('Eberechi Eze'), raw('Eberechi Eze')), slice(eze), {
      1: { ...UNDECIDED, included: false },
    }).rows

    expect(rows[0]).toMatchObject({ group: 'update', included: true })
    expect(rows[1]).toMatchObject({ group: 'update', included: false })
  })
})

describe('the user’s decisions', () => {
  it('can add a row as new despite a match', () => {
    const [row] = propose(fileRows(raw('Ann Able')), slice(member('Ann Able')), {
      0: { ...UNDECIDED, target: 'new' },
    }).rows

    expect(row).toMatchObject({ group: 'add', via: 'chosen' })
  })

  it('can choose any player as the target', () => {
    const bob = member('Bob Baker')

    const [row] = propose(fileRows(raw('Ann Able')), slice(bob), {
      0: { ...UNDECIDED, target: { player_id: bob.player.id } },
    }).rows

    expect(row).toMatchObject({ group: 'update', player_id: bob.player.id, via: 'chosen' })
  })

  it('makes a chosen player who is gone ambiguous, offering those sharing the name', () => {
    const other = member('Ann Able')

    const [row] = propose(fileRows(raw('Ann Able')), slice(other), {
      0: { ...UNDECIDED, target: { player_id: 'gone' } },
    }).rows

    expect(row).toMatchObject({
      group: 'ambiguous',
      reason: 'target_gone',
      candidates: [other.player.id],
    })
  })

  it('overrides the raw row with edits, which re-validate', () => {
    const rows = fileRows(raw('Ann Able', { current_ability_stars: 9 }))
    expect(propose(rows, slice(), {})).toMatchObject({ rows: [{ group: 'rejected' }] })

    const fixed = propose(rows, slice(), {
      0: { ...UNDECIDED, edits: { current_ability_stars: 3 } },
    }).rows[0]
    expect(fixed).toMatchObject({ group: 'add', row: { current_ability_stars: 3 } })

    const broken = propose(fileRows(raw('Ann Able')), slice(), {
      0: { ...UNDECIDED, edits: { age: 'old' } },
    }).rows[0]
    expect(broken).toMatchObject({ group: 'rejected', rejections: [{ path: ['age'] }] })
  })

  it('validates edits over a raw row that wasn’t an object', () => {
    const [row] = propose(fileRows('junk'), slice(), {
      0: { ...UNDECIDED, edits: raw('From Scratch') },
    }).rows

    expect(row).toMatchObject({ group: 'add', name: 'From Scratch' })
  })

  it('names a rejected row by its raw name, or its place in the file', () => {
    const rows = propose(fileRows({ name: 'Half Row' }, { name: ' ' }, 7), slice(), {}).rows

    expect(rows.map((r) => [r.group, r.name])).toEqual([
      ['rejected', 'Half Row'],
      ['rejected', 'Row 2'],
      ['rejected', 'Row 3'],
    ])
  })
})

describe('the possible-match hint', () => {
  it('names the near-miss player on an add, and leaves it an add', () => {
    const john = member('John Smith')

    const [row] = propose(fileRows(raw('J. Smith')), slice(john, member('Bob Baker')), {}).rows

    expect(row).toMatchObject({ group: 'add', possible_match: john.player.id })
  })

  it('has none when no squad player is close', () => {
    const [row] = propose(fileRows(raw('Ann Able')), slice(member('Bob Baker')), {}).rows

    expect(row).toMatchObject({ group: 'add', possible_match: null })
  })

  it('skips a player another included row already updates', () => {
    const john = member('John Smith')
    const rows = fileRows(raw('Jon Smith'), raw('John Smith'))

    expect(propose(rows, slice(john), {}).rows[0]).toMatchObject({ possible_match: null })
    expect(
      propose(rows, slice(john), { 1: { ...UNDECIDED, included: false } }).rows[0],
    ).toMatchObject({ possible_match: john.player.id })
  })

  it('is gone once the user says the row is a different player', () => {
    const [row] = propose(fileRows(raw('Jon Smith')), slice(member('John Smith')), {
      0: { ...UNDECIDED, target: 'new' },
    }).rows

    expect(row).toMatchObject({ group: 'add', via: 'chosen', possible_match: null })
  })

  it('updates the hinted player once the user says it is them', () => {
    const john = member('John Smith', { age: 24 })

    const [row] = propose(fileRows(raw('Jon Smith', { age: 25 })), slice(john), {
      0: { ...UNDECIDED, target: { player_id: john.player.id } },
    }).rows

    expect(row).toMatchObject({ group: 'update', player_id: john.player.id, via: 'chosen' })
  })
})

describe('an update’s diff', () => {
  const diffOf = (stored: ReturnType<typeof member>, fields: Record<string, unknown>) => {
    const [row] = propose(fileRows(raw(stored.player.name, fields)), slice(stored), {}).rows
    return (row as Extract<ProposedRow, { group: 'update' }>).diff
  }

  it('is empty when every supplied field equals what is stored', () => {
    expect(diffOf(member('Ann Able', { age: 24 }), { age: 24 })).toEqual([])
  })

  it('keeps a stored value the row doesn’t supply', () => {
    expect(diffOf(member('Ann Able', { age: 24 }), {})).toEqual([])
  })

  it('compares a stored best role by its name, keeping the group the user picked', () => {
    const stored = member('Ann Able', { best_role: 'Wing-Back::Wing-Back' })
    expect(diffOf(stored, { best_role: 'Wing-Back' })).toEqual([])
    expect(diffOf(stored, { best_role: 'IWB' })[0]).toMatchObject({
      from: 'Wing-Back::Wing-Back',
      to: 'IWB',
    })
  })

  it('lists only the changed fields, plain ones from → to', () => {
    expect(
      diffOf(member('Ann Able', { age: 24, ownership: 'owned' }), { age: 25, ownership: 'owned' }),
    ).toEqual([{ field: 'age', from: 24, to: 25, lower: false, comparable: true }])
  })

  it('names a respelled name as a change', () => {
    expect(diffOf(member('Jose Gomez'), { name: 'José Gómez' })[0]).toMatchObject({
      field: 'name',
      from: 'Jose Gomez',
      to: 'José Gómez',
    })
  })

  it('compares positions as a set, so order alone is no change', () => {
    const stored = member('Ann Able', {}, ['DC', 'DM'])

    expect(diffOf(stored, { positions: ['DM', 'DC'] })).toEqual([])
    expect(diffOf(stored, { positions: ['DM', 'DC', 'DL'] })[0]).toMatchObject({
      field: 'positions',
      from: ['DC', 'DM'],
      to: ['DM', 'DC', 'DL'],
    })
    expect(diffOf(stored, { positions: ['DC', 'ST'] })[0]).toMatchObject({ field: 'positions' })
  })

  it('treats current ability as one field and marks a drop as lower', () => {
    expect(diffOf(member('Ann Able'), { current_ability_stars: 2.5 })).toEqual([
      {
        field: 'current_ability',
        from: { current_ability_stars: 3, current_ability_scale: 'first_team' },
        to: { current_ability_stars: 2.5, current_ability_scale: 'first_team' },
        lower: true,
        comparable: true,
      },
    ])
    expect(diffOf(member('Ann Able'), { current_ability_stars: 3.5 })[0]).toMatchObject({
      lower: false,
      comparable: true,
    })
  })

  it('marks a scale flip not comparable, even at the same stars', () => {
    const stored = member('Ann Able', { current_ability_scale: 'youth' })

    expect(diffOf(stored, { current_ability_scale: 'first_team' })[0]).toMatchObject({
      field: 'current_ability',
      lower: false,
      comparable: false,
    })
  })

  it('treats potential as one field, lower when either end drops', () => {
    expect(diffOf(member('Ann Able'), { potential_ceiling: 4.5 })[0]).toMatchObject({
      field: 'potential',
      from: { floor: 3, ceiling: 4 },
      to: { floor: 3, ceiling: 4.5 },
      lower: false,
    })
    expect(diffOf(member('Ann Able'), { potential_floor: 2.5 })[0]).toMatchObject({ lower: true })
    expect(
      diffOf(member('Ann Able'), { potential_floor: 3.5, potential_ceiling: 3.5 })[0],
    ).toMatchObject({ lower: true })
  })

  it('drops a field from the diff once Keep writes its stored value back', () => {
    const stored = member('Ann Able', { age: 24, nationality: null }, ['DC'])
    const rows = fileRows(
      raw('Ann Able', {
        age: 25,
        nationality: 'GB-ENG',
        positions: ['ST'],
        current_ability_stars: 4,
        current_ability_scale: 'youth',
        potential_floor: 3.5,
        potential_ceiling: 5,
      }),
    )
    const diff = (
      propose(rows, slice(stored), {}).rows[0] as Extract<ProposedRow, { group: 'update' }>
    ).diff
    expect(diff.map((c) => c.field)).toEqual([
      'positions',
      'current_ability',
      'potential',
      'age',
      'nationality',
    ])

    const edits = Object.assign({}, ...diff.map(keepEdit))
    const kept = propose(rows, slice(stored), { 0: { ...UNDECIDED, edits } }).rows[0]

    expect(kept).toMatchObject({ group: 'update', diff: [] })
  })
})

describe('the club slice', () => {
  it('is the active club’s players with their positions', () => {
    const save = newSave()
    const club = save.clubs[0]!

    const built = clubSlice(save, club.id)

    expect(built.clubId).toBe(club.id)
    expect(built.players.map((m) => m.player.name)).toEqual(['Alan Able', 'Bob Baker'])
  })
})

describe('how values read', () => {
  const change = (field: FieldChange['field'], value: unknown) => valueText(field, value, 'GBP')

  it('uses the ratings’ and positions’ text forms', () => {
    expect(
      change('current_ability', { current_ability_stars: 3.5, current_ability_scale: 'youth' }),
    ).toBe('3.5 Y')
    expect(change('potential', { floor: 2, ceiling: 4.5 })).toBe('2–4.5')
    expect(change('positions', ['DC', 'DCR'])).toBe('D (C)')
  })

  it('writes wages and transfer values in the save’s currency', () => {
    expect(change('wage_amount', 18500)).toBe('£18,500')
    expect(change('transfer_value_low', 2500000)).toBe('£2,500,000')
    expect(valueText('transfer_value_high', 3000000, 'EUR')).toBe('€3,000,000')
    expect(change('wage_amount', 9500.4)).toBe('£9,500.40')
  })

  it('writes vocabularies as the editor labels them', () => {
    expect(change('contract_type', 'full_time')).toBe('Full-time')
    expect(change('wage_period', 'per_annum')).toBe('Per annum')
    expect(change('playing_time', 'star_player')).toBe('Star Player')
    expect(change('playing_time', 'unheard_of')).toBe('unheard_of')
    expect(change('counts_as_foreign', true)).toBe('Yes')
    expect(change('counts_as_foreign', false)).toBe('No')
  })

  it('writes a best role by its name, not its group', () => {
    expect(change('best_role', 'Wing-Back::Inside Wing-Back')).toBe('Inside Wing-Back')
    expect(change('best_role', 'SK')).toBe('SK')
  })

  it('writes plain values as they are, and none as a dash', () => {
    expect(change('age', 24)).toBe('24')
    expect(change('nationality', 'GB-ENG')).toBe('GB-ENG')
    expect(change('age', null)).toBe('—')
    expect(change('age', undefined)).toBe('—')
  })

  it('labels every field', () => {
    expect(FIELD_LABELS.current_ability).toBe('Current ability')
  })
})

describe('a row’s badge', () => {
  const badge = (fields: Record<string, unknown>) =>
    badgeOf({ index: 0, name: 'X', raw: {}, row: null, included: true, ...fields } as ProposedRow)

  it('says where the row stands, and whether it needs a decision', () => {
    expect(badge({ group: 'update', diff: [{}, {}] })).toEqual({
      text: 'update · 2',
      needsDecision: false,
    })
    expect(badge({ group: 'update', diff: [] })).toEqual({
      text: 'unchanged',
      needsDecision: false,
    })
    expect(badge({ group: 'add', possible_match: null })).toEqual({
      text: 'add',
      needsDecision: false,
    })
    expect(badge({ group: 'add', possible_match: 'p' })).toEqual({
      text: 'add · could be same',
      needsDecision: true,
    })
    expect(badge({ group: 'ambiguous', reason: 'several', candidates: ['a', 'b'] })).toEqual({
      text: 'ambiguous',
      needsDecision: true,
    })
    expect(badge({ group: 'ambiguous', reason: 'collision', candidates: ['a'] }).text).toBe(
      'ambiguous',
    )
    expect(badge({ group: 'ambiguous', reason: 'target_gone', candidates: [] }).text).toBe(
      'ambiguous',
    )
    expect(badge({ group: 'rejected', rejections: [] })).toEqual({
      text: 'won’t import',
      needsDecision: true,
    })
  })

  it('says not imported for an unticked row, whatever its group', () => {
    expect(badge({ group: 'rejected', rejections: [], included: false })).toEqual({
      text: 'not imported',
      needsDecision: false,
    })
  })
})
