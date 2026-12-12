// What a commit sends (ADR 0014 §6), and how its rows are counted for the
// header and the result notice (§8).
import { describe, expect, it } from 'vite-plus/test'
import { validateBatch } from '@thoross/fm-squad-planner-shared'
import {
  blockingText,
  buildBatch,
  buildCommit,
  canCommit,
  countsOf,
  importNotice,
  refusedRows,
} from '#lib/import/batch.ts'
import { UNDECIDED, propose } from '#lib/import/propose.ts'
import { CLUB, fileRows, member, raw, slice } from './testing/club'

describe('the batch', () => {
  it('creates an added player with a fresh id, the club, and only the supplied fields', () => {
    const rows = fileRows(raw('New Boy', { age: 19, selected_slot: 'DC' }))
    const club = slice()

    const batch = buildBatch(propose(rows, club, {}), club)

    expect(batch.writes).toEqual([
      {
        op: 'create',
        entity: 'player',
        row: {
          id: expect.stringMatching(/^[0-9a-f-]{36}$/),
          club_id: CLUB,
          name: 'New Boy',
          current_ability_stars: 3,
          current_ability_scale: 'first_team',
          potential_floor: 3,
          potential_ceiling: 4,
          age: 19,
        },
        positions: ['DC'],
      },
    ])
    // The entity's defaults fill the rest when the batch is parsed.
    const parsed = validateBatch(batch)
    expect(parsed.ok && parsed.value.writes[0]).toMatchObject({
      row: { ownership: 'owned', availability: 'available', notes: null },
    })
  })

  it('updates a player on their base version with only the diff’s fields changed', () => {
    const ann = member('Ann Able', { age: 24, notes: 'Captain', availability: 'injured' }, ['DC'])
    const rows = fileRows(
      raw('Ann Able', {
        age: 25,
        current_ability_stars: 3.5,
        current_ability_scale: 'youth',
        potential_floor: 2,
        potential_ceiling: 5,
      }),
    )
    const club = slice(ann)

    const [write] = buildBatch(propose(rows, club, {}), club).writes

    expect(write).toEqual({
      op: 'update',
      entity: 'player',
      row: {
        ...ann.player,
        age: 25,
        current_ability_stars: 3.5,
        current_ability_scale: 'youth',
        potential_floor: 2,
        potential_ceiling: 5,
        version: 1,
      },
    })
  })

  it('sends positions only when the set changed', () => {
    const ann = member('Ann Able', {}, ['DC'])
    const club = slice(ann)

    const [write] = buildBatch(
      propose(fileRows(raw('Ann Able', { positions: ['DC', 'DM'] })), club, {}),
      club,
    ).writes

    expect(write).toMatchObject({ op: 'update', positions: ['DC', 'DM'] })
  })

  it('leaves out unchanged matches, unticked rows and rejected rows', () => {
    const club = slice(member('Same Guy'), member('Left Out'))
    const rows = fileRows(raw('Same Guy'), raw('Left Out', { age: 30 }), raw('Broken', { age: -4 }))

    const proposal = propose(rows, club, { 1: { ...UNDECIDED, included: false } })

    expect(buildBatch(proposal, club).writes).toEqual([])
  })

  it('refuses to build while an included row is ambiguous', () => {
    const club = slice(member('Twin'), member('Twin'))

    expect(() => buildBatch(propose(fileRows(raw('Twin')), club, {}), club)).toThrow(/ambiguous/)
  })

  it('mints a new batch id each time it is built', () => {
    const club = slice()
    const proposal = propose(fileRows(raw('New Boy')), club, {})

    expect(buildBatch(proposal, club).batch_id).not.toBe(buildBatch(proposal, club).batch_id)
  })
})

describe('the counts', () => {
  const club = slice(member('Changed', { age: 20 }), member('Same'), member('Twin'), member('Twin'))
  const rows = fileRows(
    raw('Changed', { age: 21 }),
    raw('Same'),
    raw('Brand New'),
    raw('Twin'),
    raw('Broken', { age: -1 }),
    raw('Skipped'),
  )

  it('count each group, and name the rows not imported', () => {
    const counts = countsOf(propose(rows, club, { 5: { ...UNDECIDED, included: false } }))

    expect(counts).toEqual({
      updated: 1,
      unchanged: 1,
      added: 1,
      ambiguous: ['Twin'],
      notImported: ['Broken', 'Skipped'],
    })
    expect(canCommit(counts)).toBe(false)
  })

  it('allow a commit once nothing ambiguous is included and something is written', () => {
    const counts = countsOf(propose(rows, club, { 3: { ...UNDECIDED, included: false } }))

    expect(canCommit(counts)).toBe(true)
    expect(canCommit({ ...counts, updated: 0, added: 0 })).toBe(false)
  })

  it('name what blocks the commit', () => {
    const counts = countsOf(propose(rows, club, {}))

    expect(blockingText(counts)).toBe('1 ambiguous row to resolve before you can import: Twin.')
    expect(blockingText({ ...counts, ambiguous: ['Twin', 'Josh Nichols'] })).toBe(
      '2 ambiguous rows to resolve before you can import: Twin, Josh Nichols.',
    )
    expect(blockingText({ ...counts, ambiguous: [] })).toBeNull()
  })

  it('are blocked by rows the reload changed until each is checked, named after the ambiguous', () => {
    const counts = countsOf(propose(rows, club, { 3: { ...UNDECIDED, included: false } }))

    expect(canCommit(counts, ['Ann Able'])).toBe(false)
    expect(blockingText(counts, ['Ann Able'])).toBe(
      '1 row changed by the reload to check before you can import: Ann Able.',
    )
    expect(blockingText({ ...counts, ambiguous: ['Twin'] }, ['Ann Able', 'Bo Best'])).toBe(
      '1 ambiguous row to resolve and 2 rows changed by the reload to check before you can import: Twin, Ann Able, Bo Best.',
    )
    expect(canCommit(counts, [])).toBe(true)
  })

  it('read as the result notice', () => {
    expect(
      importNotice({
        updated: 8,
        added: 3,
        unchanged: 12,
        ambiguous: [],
        notImported: ['Jon Smith'],
      }),
    ).toBe('8 updated, 3 added, 12 unchanged, 1 not imported: Jon Smith')
    expect(
      importNotice({ updated: 0, added: 2, unchanged: 0, ambiguous: [], notImported: [] }),
    ).toBe('0 updated, 2 added, 0 unchanged, 0 not imported')
  })
})

describe('the commit', () => {
  it('names the file row behind each write, so a refusal lands on its row', () => {
    const ann = member('Ann Able', { age: 24 })
    const club = slice(ann)
    const rows = fileRows(raw('Off'), raw('Ann Able', { age: 25 }), raw('Bo Best'))

    const { batch, rowOf } = buildCommit(
      propose(rows, club, { 0: { ...UNDECIDED, included: false } }),
      club,
    )

    expect(batch.writes.map((w) => w.op)).toEqual(['update', 'create'])
    expect(rowOf).toEqual([1, 2])
  })

  it('puts a refusal on the row whose write it refused, by id or by write index', () => {
    const ann = member('Ann Able', { age: 24 })
    const club = slice(ann)
    const commit = buildCommit(
      propose(fileRows(raw('Ann Able', { age: 25 }), raw('Bo Best')), club, {}),
      club,
    )
    const rejection = (id: string | null, index: number | null) => ({
      entity: 'player' as const,
      id,
      label: null,
      index,
      rule: 'shape' as const,
      path: [],
      message: `refused ${id ?? index}`,
    })

    const rows = refusedRows(commit, [
      rejection(ann.player.id, null),
      rejection(null, 1),
      rejection('nobody', null),
      rejection(null, null),
    ])

    expect([...rows]).toEqual([
      [0, [rejection(ann.player.id, null)]],
      [1, [rejection(null, 1)]],
    ])
  })
})
