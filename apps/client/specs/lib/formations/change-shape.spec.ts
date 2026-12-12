import { describe, expect, it } from 'vite-plus/test'
import { validateSaveAfterBatch, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import {
  changeShape,
  displacedBy,
  nobodySummary,
  shapeChange,
  shapeChangeProblem,
  slotsOf,
  suggestPairings,
  type Pairings,
} from '#lib/formations/change-shape.ts'
import { positionsOf } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { inReadingOrder } from '#lib/formations/shape.ts'
import { applyEdits, type Edit } from '#lib/save/write-queue.ts'
import { chartSave, slotted } from '../depth-chart/testing/chart-save'
import { id } from '#specs/fixtures/utils.ts'

const preset = (name: string) => PRESETS.find((p) => p.name === name)!.slots
const codes = (text: string) => text.split(' ') as SlotCode[]
const pairs = (entries: Record<string, string | null>): Pairings =>
  new Map(Object.entries(entries)) as Pairings

/** `edits` applied, checked against the save-wide rules as one batch would be. */
function apply(save: SaveBundle, edits: readonly Edit[]): SaveBundle {
  const after = applyEdits(save, edits)
  const batch = { batch_id: id(), writes: edits.map((e) => ({ ...e, version: 1 })) } as never
  expect(validateSaveAfterBatch(batch, after)).toEqual([])
  return after
}

describe('shapeChange', () => {
  it('splits two sets into kept, removed and added, each in reading order', () => {
    expect(shapeChange(preset('4-2-3-1'), preset('4-3-3 (holding DM)'))).toEqual({
      kept: codes('GK DL DCL DCR DR AML AMR ST'),
      removed: codes('DML DMR AMC'),
      added: codes('DM MCL MCR'),
    })
  })
})

describe('suggestPairings', () => {
  it('pairs within a position group first', () => {
    expect(suggestPairings(codes('DML'), codes('MCL DM'))).toEqual(pairs({ DML: 'DM' }))
  })

  it('then the nearest grid cell', () => {
    expect(suggestPairings(codes('DML DMR AMC'), codes('DM MCL MCR'))).toEqual(
      pairs({ DML: 'DM', DMR: 'MCR', AMC: 'MCL' }),
    )
    expect(suggestPairings(codes('DM MCL MCR'), codes('DML DMR AMC'))).toEqual(
      pairs({ DM: 'DML', MCL: 'AMC', MCR: 'DMR' }),
    )
  })

  it('same side first among cells equally near', () => {
    // AMCL is a diagonal step from both MC and ML, in three different groups.
    expect(suggestPairings(codes('AMCL'), codes('MC ML'))).toEqual(pairs({ AMCL: 'ML' }))
    expect(suggestPairings(codes('AMCR'), codes('MC MR'))).toEqual(pairs({ AMCR: 'MR' }))
  })

  it('gives each added code to one removed code at most', () => {
    const suggested = suggestPairings(codes('DML DMR AML AMR'), codes('ML MCL MCR MR'))
    expect(suggested).toEqual(pairs({ DML: 'MCL', DMR: 'MCR', AML: 'ML', AMR: 'MR' }))
  })

  it('leaves a removed code with Nobody once the added codes run out', () => {
    expect(suggestPairings(codes('DML DMR'), codes('DM'))).toEqual(pairs({ DML: 'DM', DMR: null }))
  })

  it('pairs only the codes it is given', () => {
    expect(suggestPairings(codes('AMC'), codes('DM MCL MCR'))).toEqual(pairs({ AMC: 'MCL' }))
  })
})

/** A 4-2-3-1 with Rice and Partey at DML, Odegaard at AMC, Saka at AMR, Raya in goal. */
function filled() {
  const chart = chartSave([
    ['Rice', ['DM']],
    ['Partey', ['DM']],
    ['Odegaard', ['AMC']],
    ['Saka', ['AMR']],
    ['Raya', ['GK']],
  ])
  const { at, idOf } = chart
  let save = chart.save
  save = slotted(save, at('DML').id, [idOf('Rice'), idOf('Partey')])
  save = slotted(save, at('AMC').id, [idOf('Odegaard')])
  save = slotted(save, at('AMR').id, [idOf('Saka')])
  save = slotted(save, at('GK').id, [idOf('Raya')])
  save.formation_positions = save.formation_positions.map((p) =>
    p.slot_code === 'DML'
      ? {
          ...p,
          depth: 3,
          in_possession_role: 'Defensive Midfielder',
          out_of_possession_role: 'Defensive Midfielder',
        }
      : p,
  )
  return { ...chart, save }
}

const holding = preset('4-3-3 (holding DM)')

describe('displacedBy', () => {
  it('lists the removed codes that have players, with their names in rank order', () => {
    const { save, formationId } = filled()
    expect(displacedBy(save, formationId, holding)).toEqual([
      { code: 'DML', names: ['Rice', 'Partey'] },
      { code: 'AMC', names: ['Odegaard'] },
    ])
  })

  it('is empty when no removed code has players', () => {
    const { save, formationId } = chartSave([])
    expect(displacedBy(save, formationId, holding)).toEqual([])
  })
})

describe('changeShape', () => {
  it('keeps the kept codes’ position rows: id, depth, roles and depth slots', () => {
    const { save, formationId, at } = filled()
    const before = [at('GK'), at('AMR')]
    const keptSlots = save.depth_slots.filter((s) =>
      before.some((p) => p.id === s.formation_position_id),
    )
    const { edits } = changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: 'MCL' }))
    const after = apply(save, edits)
    for (const position of before) {
      const kept = after.formation_positions.find((p) => p.id === position.id)!
      expect({ ...kept, sort_order: 0 }).toEqual({ ...position, sort_order: 0 })
    }
    expect(after.depth_slots).toEqual(expect.arrayContaining(keptSlots))
    expect(edits.some((e) => e.op === 'delete' && e.id === at('GK').id)).toBe(false)
  })

  it('leaves the formation with the new eleven in reading order, and its name alone', () => {
    const { save, formationId } = filled()
    const { edits } = changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: 'MCL' }))
    const after = apply(save, edits)
    expect(slotsOf(after, formationId)).toEqual(codes('GK DL DCL DCR DR DM MCL MCR AML AMR ST'))
    expect(positionsOf(after, formationId).map((p) => p.sort_order)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(after.formations).toEqual(save.formations)
  })

  it('carries ranks in order and the removed position’s depth, and roles within one group', () => {
    const { save, formationId, idOf } = filled()
    const { edits } = changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: 'MCL' }))
    const after = apply(save, edits)
    const dm = positionsOf(after, formationId).find((p) => p.slot_code === 'DM')!
    expect(dm).toMatchObject({
      depth: 3,
      in_possession_role: 'Defensive Midfielder',
      out_of_possession_role: 'Defensive Midfielder',
    })
    const ranked = (positionId: string) =>
      after.depth_slots
        .filter((s) => s.formation_position_id === positionId)
        .sort((a, b) => a.rank - b.rank)
        .map((s) => [s.player_id, s.rank])
    expect(ranked(dm.id)).toEqual([
      [idOf('Rice'), 1],
      [idOf('Partey'), 2],
    ])
    // AMC → MCL crosses groups: depth carries, roles don't.
    const mcl = positionsOf(after, formationId).find((p) => p.slot_code === 'MCL')!
    expect(mcl).toMatchObject({ depth: 2, in_possession_role: null, out_of_possession_role: null })
    expect(ranked(mcl.id)).toEqual([[idOf('Odegaard'), 1]])
  })

  it('starts unpaired added codes empty, at depth 2 with no roles', () => {
    const { save, formationId } = filled()
    const { edits } = changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: 'MCL' }))
    const after = apply(save, edits)
    const mcr = positionsOf(after, formationId).find((p) => p.slot_code === 'MCR')!
    expect(mcr).toMatchObject({ depth: 2, in_possession_role: null, out_of_possession_role: null })
    expect(after.depth_slots.filter((s) => s.formation_position_id === mcr.id)).toEqual([])
  })

  it('sends players moved to Nobody to Not in this formation, and names them', () => {
    const { save, formationId, idOf } = filled()
    const { edits, summary } = changeShape(save, formationId, holding, pairs({ DML: null }))
    const after = apply(save, edits)
    const slottedIds = new Set(after.depth_slots.map((s) => s.player_id))
    for (const name of ['Rice', 'Partey', 'Odegaard']) {
      expect(slottedIds.has(idOf(name))).toBe(false)
      expect(after.players.some((p) => p.name === name)).toBe(true)
    }
    // AMC is not in the pairings, so it is Nobody too.
    expect(summary).toBe(
      'Rice, Partey and Odegaard go to Not in this formation, and stay in the squad.',
    )
  })

  it('names a player moved to Nobody from two codes once', () => {
    const chart = filled()
    const save = slotted(chart.save, chart.at('AMC').id, [chart.idOf('Rice')])
    const { summary } = changeShape(save, chart.formationId, holding, new Map())
    expect(summary).toBe(
      'Rice, Partey and Odegaard go to Not in this formation, and stay in the squad.',
    )
  })

  it('names one player moved to Nobody in the singular', () => {
    const { save, formationId } = filled()
    const { summary } = changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: null }))
    expect(summary).toBe('Odegaard goes to Not in this formation, and stays in the squad.')
  })

  it('says when a player moved to Nobody is still on the chart elsewhere', () => {
    const chart = filled()
    const save = slotted(chart.save, chart.at('ST').id, [chart.idOf('Odegaard')])
    const { edits, summary } = changeShape(
      save,
      chart.formationId,
      holding,
      pairs({ DML: 'DM', AMC: null }),
    )
    apply(save, edits)
    expect(summary).toBe('Odegaard comes off AMC and stays on the chart elsewhere.')
  })

  it('has no summary when nobody is displaced', () => {
    const { save, formationId } = filled()
    expect(changeShape(save, formationId, holding, pairs({ DML: 'DM', AMC: 'MCL' })).summary).toBe(
      '',
    )
  })

  it('is one batch that passes formation_size when nobody is on the chart', () => {
    const { save, formationId } = chartSave([])
    const { edits } = changeShape(save, formationId, preset('4-4-2'), new Map())
    const after = apply(save, edits)
    expect(slotsOf(after, formationId)).toEqual(inReadingOrder(preset('4-4-2')))
  })
})

describe('shapeChangeProblem', () => {
  it('applies the shape rules, then refuses an unchanged set', () => {
    const now = preset('4-2-3-1')
    expect(shapeChangeProblem(now, codes('GK DL'))).toBe('Pick 9 more positions.')
    expect(shapeChangeProblem(now, [...now].reverse())).toBe('Pick a different shape.')
    expect(shapeChangeProblem(now, holding)).toBeNull()
  })
})

describe('nobodySummary', () => {
  it('is the summary changeShape gives, without the batch', () => {
    const { save, formationId } = filled()
    expect(nobodySummary(save, formationId, holding, pairs({ DML: 'DM' }))).toBe(
      'Odegaard goes to Not in this formation, and stays in the squad.',
    )
  })
})
