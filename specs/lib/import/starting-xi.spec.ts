// The starting eleven (ADR 0014 §7, ADR 0019 §§3–4): inference from the
// marked rows, the formation they go into, what placement says it will do,
// and the writes it adds to the import's one batch.
import { describe, expect, it } from 'vitest'
import {
  ENTITY_SCHEMAS,
  validateBatch,
  validateSaveAfterBatch,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { buildBatch, canCommit, countsOf } from '#lib/import/batch.ts'
import { UNDECIDED, clubSlice, propose, type Decisions } from '#lib/import/propose.ts'
import {
  XI_DEFAULTS,
  outOfPosition,
  startingXiOf,
  xiNotice,
  type StartingXi,
  type XiChoices,
} from '#lib/import/starting-xi.ts'
import { addFormation, positionsOf } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { applied, stored } from '../season/testing/advanced'
import { id, newSave, player } from '../storage/testing/fixtures'
import { fileRows, raw } from './testing/club'

/** `save` with `players` in a position, rank 1 first, each slot stored at version 1. */
const slottedAt = (save: SaveBundle, positionId: string, players: readonly string[]) => ({
  ...save,
  depth_slots: [
    ...save.depth_slots,
    ...players.map((player_id, index) =>
      ENTITY_SCHEMAS.depth_slot.parse({
        id: id(),
        formation_position_id: positionId,
        player_id,
        rank: index + 1,
        version: 1,
      }),
    ),
  ],
})

const FOUR_2_3_1 = PRESETS[1].slots
const FOUR_4_2 = PRESETS[0].slots

/** One row per slot, each player natural there and picked there. */
const elevenRaws = (slots: readonly SlotCode[], prefix = 'P') =>
  slots.map((slot) => raw(`${prefix} ${slot}`, { positions: [slot], selected_slot: slot }))

/** A save whose club has `formations` (name and slots), the first active. */
function saveWith(...formations: [string, readonly SlotCode[]][]): SaveBundle {
  let save = newSave()
  for (const [name, slots] of formations) {
    save = applyEdits(save, addFormation(save, save.clubs[0], name, slots))
  }
  if (formations.length > 0) {
    save.clubs[0] = { ...save.clubs[0], active_formation_id: save.formations[0].id }
  }
  return stored(save)
}

function xiFor(
  save: SaveBundle,
  raws: unknown[],
  decisions: Decisions = {},
  choices: XiChoices = XI_DEFAULTS,
): StartingXi {
  const club = save.clubs[0]
  return startingXiOf(
    propose(fileRows(...raws), clubSlice(save, club.id), decisions),
    save,
    club,
    choices,
  )
}

/** Commit the file with its eleven, checked as the store checks a batch. */
function commit(save: SaveBundle, raws: unknown[], choices: XiChoices = XI_DEFAULTS) {
  const club = save.clubs[0]
  const slice = clubSlice(save, club.id)
  const proposal = propose(fileRows(...raws), slice, {})
  const xi = startingXiOf(proposal, save, club, choices)
  const batch = buildBatch(proposal, slice, { xi, save, club })
  const parsed = validateBatch(batch)
  expect(parsed.ok && []).toEqual(parsed.ok ? [] : parsed.rejections)
  const after = applied(save, parsed.ok ? parsed.value : batch)
  expect(validateSaveAfterBatch(batch, after)).toEqual([])
  return { batch, after, xi }
}

/** Who holds each rank of `code` in `formationId`, by name. */
function chartAt(save: SaveBundle, formationId: string, code: string): string[] {
  const position = positionsOf(save, formationId).find((p) => p.slot_code === code)!
  return save.depth_slots
    .filter((s) => s.formation_position_id === position.id)
    .sort((a, b) => a.rank - b.rank)
    .map((s) => save.players.find((p) => p.id === s.player_id)!.name)
}

describe('inferring the eleven', () => {
  it('is nothing when no row is marked: the file imports as before', () => {
    expect(xiFor(saveWith(), [raw('Ann Able')]).kind).toBe('none')
  })

  it.each([
    ['ten marked', elevenRaws(FOUR_2_3_1).slice(1).concat(raw('Spare'))],
    [
      'two on one slot',
      [
        ...elevenRaws(FOUR_2_3_1).slice(0, 10),
        raw('Twin', { selected_slot: 'GK', positions: ['GK'] }),
      ],
    ],
    [
      'no keeper',
      [
        ...elevenRaws(FOUR_2_3_1).slice(1),
        raw('Wide', { selected_slot: 'WBL', positions: ['WBL'] }),
      ],
    ],
    ['twelve marked', [...elevenRaws(FOUR_2_3_1), raw('Extra', { selected_slot: 'DC' })]],
  ])('warns, without blocking, when %s', (_, raws) => {
    const save = saveWith()
    expect(xiFor(save, raws).kind).toBe('incomplete')
  })

  it('counts only included rows: unticking one of the eleven makes it incomplete', () => {
    const save = saveWith()
    const raws = elevenRaws(FOUR_2_3_1)
    expect(xiFor(save, raws).kind).toBe('placed')
    expect(xiFor(save, raws, { 3: { ...UNDECIDED, included: false } }).kind).toBe('incomplete')
  })

  it('counts only rows that will import: a rejected row is not one of the eleven', () => {
    const raws = elevenRaws(FOUR_2_3_1)
    raws[4] = { ...raws[4], current_ability_stars: 5, potential_ceiling: 4 }
    expect(xiFor(saveWith(), raws).kind).toBe('incomplete')
  })
})

describe('the formation the eleven go into', () => {
  it('is an existing formation with the same slot set, the active one first', () => {
    const save = saveWith(['Plan A', FOUR_4_2], ['Plan B', FOUR_2_3_1], ['Plan C', FOUR_2_3_1])
    save.clubs[0] = { ...save.clubs[0], active_formation_id: save.formations[2].id }
    const xi = xiFor(save, elevenRaws(FOUR_2_3_1))
    expect(xi.kind === 'placed' && xi.target).toMatchObject({
      kind: 'existing',
      formation: { name: 'Plan C' },
      active: true,
    })
  })

  it('is the first matching tab by sort order when the active one doesn’t match', () => {
    const save = saveWith(['Plan A', FOUR_4_2], ['Plan B', FOUR_2_3_1], ['Plan C', FOUR_2_3_1])
    const xi = xiFor(save, elevenRaws(FOUR_2_3_1))
    expect(xi.kind === 'placed' && xi.target).toMatchObject({
      kind: 'existing',
      formation: { name: 'Plan B' },
      active: false,
    })
  })

  it('is a new formation named after the matching preset, active when the club has none', () => {
    const xi = xiFor(saveWith(), elevenRaws(FOUR_2_3_1))
    expect(xi.kind === 'placed' && xi.target).toEqual({
      kind: 'new',
      slots: ['GK', 'DL', 'DCL', 'DCR', 'DR', 'DML', 'DMR', 'AML', 'AMC', 'AMR', 'ST'],
      defaultName: '4-2-3-1',
      name: '4-2-3-1',
      active: true,
      offerActive: false,
    })
  })

  it('is named by its bands when no preset matches, and the name is editable', () => {
    const slots = [
      'GK',
      'DL',
      'DCL',
      'DC',
      'DCR',
      'DR',
      'MCL',
      'MC',
      'MCR',
      'STL',
      'STR',
    ] as SlotCode[]
    const save = saveWith()
    const named = xiFor(save, elevenRaws(slots))
    expect(named.kind === 'placed' && named.target).toMatchObject({ name: '5-3-2' })
    const renamed = xiFor(save, elevenRaws(slots), {}, { name: '  Bus  ', makeActive: false })
    expect(renamed.kind === 'placed' && renamed.target).toMatchObject({
      name: 'Bus',
      defaultName: '5-3-2',
    })
    const cleared = xiFor(save, elevenRaws(slots), {}, { name: '', makeActive: false })
    expect(cleared.kind === 'placed' && cleared.target).toMatchObject({ name: '5-3-2' })
  })

  it('becomes active only on the checkbox when the club already has an active formation', () => {
    const save = saveWith(['Plan A', FOUR_4_2])
    const off = xiFor(save, elevenRaws(FOUR_2_3_1))
    expect(off.kind === 'placed' && off.target).toMatchObject({ active: false, offerActive: true })
    const on = xiFor(save, elevenRaws(FOUR_2_3_1), {}, { name: null, makeActive: true })
    expect(on.kind === 'placed' && on.target).toMatchObject({ active: true })
  })
})

describe('placement', () => {
  it('notes a pick out of the row’s positions, and doesn’t reject it', () => {
    const club = saveWith()
    const rows = fileRows(
      raw('Odd One', { positions: ['DC'], selected_slot: 'ST' }),
      raw('Fits', { selected_slot: 'DC' }),
    )
    const proposal = propose(rows, clubSlice(club, club.clubs[0].id), {})
    expect(proposal.rows.map((r) => [r.group, outOfPosition(r)])).toEqual([
      ['add', true],
      ['add', false],
    ])
  })

  it('lists what it will do in ADR 0007’s wording', () => {
    let save = saveWith(['Plan A', FOUR_2_3_1])
    const formationId = save.formations[0].id
    const dcr = positionsOf(save, formationId).find((p) => p.slot_code === 'DCR')!
    const keeper = positionsOf(save, formationId).find((p) => p.slot_code === 'GK')!
    const [gabriel, kiwior, raya] = ['Gabriel', 'Kiwior', 'P GK'].map((name) =>
      ENTITY_SCHEMAS.player.parse({
        id: id(),
        club_id: save.clubs[0].id,
        name,
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4,
        version: 1,
      }),
    )
    const slot = (positionId: string, player_id: string, rank: number) =>
      ENTITY_SCHEMAS.depth_slot.parse({
        id: id(),
        formation_position_id: positionId,
        player_id,
        rank,
        version: 1,
      })
    save = {
      ...save,
      players: [...save.players, gabriel, kiwior, raya],
      depth_slots: [
        slot(dcr.id, gabriel.id, 1),
        slot(dcr.id, kiwior.id, 2),
        slot(keeper.id, raya.id, 1),
      ],
    }
    const raws = elevenRaws(FOUR_2_3_1)
    raws[3] = raw('Saliba', { positions: ['DCR'], selected_slot: 'DCR' })

    const xi = xiFor(save, raws)

    expect(xi.kind === 'placed' && xi.lines).toEqual([
      'P GK stays GK #1',
      'P DL → DL #1',
      'P DCL → DCL #1',
      'Saliba → DCR #1; Gabriel and below move down one; DCR grows to 3 slots',
      'P DR → DR #1',
      'P DML → DML #1',
      'P DMR → DMR #1',
      'P AML → AML #1',
      'P AMC → AMC #1',
      'P AMR → AMR #1',
      'P ST → ST #1',
    ])
  })

  it('names a reorder when the pick already holds the position lower down', () => {
    let save = saveWith(['Plan A', FOUR_2_3_1])
    const dcr = positionsOf(save, save.formations[0].id).find((p) => p.slot_code === 'DCR')!
    const [gabriel, kiwior] = ['Gabriel', 'Kiwior'].map((name) =>
      ENTITY_SCHEMAS.player.parse({ ...player(save.clubs[0].id, name), version: 1 }),
    )
    save = slottedAt({ ...save, players: [...save.players, gabriel, kiwior] }, dcr.id, [
      gabriel.id,
      kiwior.id,
    ])
    const raws = elevenRaws(FOUR_2_3_1)
    raws[3] = raw('Kiwior', { positions: ['DCR'], selected_slot: 'DCR' })

    const xi = xiFor(save, raws)

    expect(xi.kind === 'placed' && xi.lines[3]).toBe(
      'Kiwior was already in DCR, so this reorders them: Kiwior → DCR #1; Gabriel moves down one',
    )
  })

  it('writes everything in the import’s one batch, growing a full position', () => {
    let save = saveWith(['Plan A', FOUR_2_3_1])
    const formationId = save.formations[0].id
    const st = positionsOf(save, formationId).find((p) => p.slot_code === 'ST')!
    const holders = ['Jesus', 'Havertz'].map((name) =>
      ENTITY_SCHEMAS.player.parse({
        id: id(),
        club_id: save.clubs[0].id,
        name,
        current_ability_stars: 3,
        current_ability_scale: 'first_team',
        potential_floor: 3,
        potential_ceiling: 4,
        version: 1,
      }),
    )
    save = {
      ...save,
      players: [...save.players, ...holders],
      depth_slots: holders.map((p, i) =>
        ENTITY_SCHEMAS.depth_slot.parse({
          id: id(),
          formation_position_id: st.id,
          player_id: p.id,
          rank: i + 1,
          version: 1,
        }),
      ),
    }

    const { batch, after } = commit(save, elevenRaws(FOUR_2_3_1))

    expect(chartAt(after, formationId, 'ST')).toEqual(['P ST', 'Jesus', 'Havertz'])
    expect(chartAt(after, formationId, 'GK')).toEqual(['P GK'])
    expect(positionsOf(after, formationId).find((p) => p.slot_code === 'ST')!.depth).toBe(3)
    expect(batch.writes.filter((w) => w.entity === 'player')).toHaveLength(11)
    expect(batch.writes.filter((w) => w.entity === 'depth_slot' && w.op === 'create')).toHaveLength(
      11,
    )
    expect(batch.writes.filter((w) => w.entity === 'depth_slot' && w.op === 'update')).toHaveLength(
      2,
    )
  })

  it('creates a new formation, active when the club has none, and places the eleven in it', () => {
    const save = saveWith()
    const { after, xi } = commit(save, elevenRaws(FOUR_2_3_1))
    const formation = after.formations.find((f) => f.name === '4-2-3-1')!
    expect(after.clubs[0].active_formation_id).toBe(formation.id)
    expect(positionsOf(after, formation.id).map((p) => [p.slot_code, p.depth])).toEqual(
      ['GK', 'DL', 'DCL', 'DCR', 'DR', 'DML', 'DMR', 'AML', 'AMC', 'AMR', 'ST'].map((c) => [c, 2]),
    )
    expect(chartAt(after, formation.id, 'AMC')).toEqual(['P AMC'])
    expect(xiNotice(xi)).toBe(
      'Starting XI placed at rank 1 in a new formation, 4-2-3-1, now active.',
    )
  })

  it('leaves the active formation alone unless the checkbox is ticked', () => {
    const save = saveWith(['Plan A', FOUR_4_2])
    const was = save.clubs[0].active_formation_id
    const unticked = commit(save, elevenRaws(FOUR_2_3_1))
    expect(unticked.after.clubs[0].active_formation_id).toBe(was)
    expect(xiNotice(unticked.xi)).toBe('Starting XI placed at rank 1 in a new formation, 4-2-3-1.')
    const ticked = commit(save, elevenRaws(FOUR_2_3_1), { name: 'Mine', makeActive: true }).after
    expect(ticked.clubs[0].active_formation_id).toBe(
      ticked.formations.find((f) => f.name === 'Mine')!.id,
    )
  })

  it('places a matched player already in the squad, and re-importing places nothing new', () => {
    const save = saveWith(['Plan A', FOUR_2_3_1])
    const { after, xi } = commit(save, elevenRaws(FOUR_2_3_1))
    expect(xiNotice(xi)).toBe('Starting XI placed at rank 1 in Plan A.')
    const again = xiFor(after, elevenRaws(FOUR_2_3_1))
    expect(again.kind === 'placed' && again.changes).toBe(false)
    expect(xiNotice(again)).toBe('Starting XI already at rank 1 in Plan A.')
    const club = after.clubs[0]
    const slice = clubSlice(after, club.id)
    const proposal = propose(fileRows(...elevenRaws(FOUR_2_3_1)), slice, {})
    expect(buildBatch(proposal, slice, { xi: again, save: after, club }).writes).toEqual([])
  })

  it('makes an unchanged squad committable when its eleven still need placing', () => {
    const save = saveWith(['Plan A', FOUR_2_3_1])
    const { after } = commit(save, elevenRaws(FOUR_2_3_1))
    const moved = { ...after, depth_slots: [] }
    const club = moved.clubs[0]
    const proposal = propose(fileRows(...elevenRaws(FOUR_2_3_1)), clubSlice(moved, club.id), {})
    const counts = countsOf(proposal)
    expect(counts).toMatchObject({ updated: 0, added: 0 })
    expect(canCommit(counts)).toBe(false)
    const xi = startingXiOf(proposal, moved, club)
    expect(canCommit(counts, [], xi)).toBe(true)
    const placed = commit(moved, elevenRaws(FOUR_2_3_1)).batch.writes
    expect(placed.map((w) => `${w.op} ${w.entity}`)).toEqual(
      FOUR_2_3_1.map(() => 'create depth_slot'),
    )
  })
})
