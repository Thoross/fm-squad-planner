import { describe, expect, it } from 'vitest'
import { gridOf, moveCursor, squadGroupsOf } from '#lib/depth-chart/grid.ts'
import { changeDepth } from '#lib/depth-chart/operations.ts'
import { applyEdits } from '#lib/save/write-queue.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Kai Havertz', ['AMC'], { current_ability_stars: 4 }],
  ['Bukayo Saka', ['AMR'], { current_ability_stars: 3.5, current_ability_scale: 'youth' }],
  ['Jakub Kiwior', ['DC']],
])
const { formationId, at, idOf } = squad
const AMC = at('AMC').id
const save = slotted(squad.save, AMC, [idOf('Kai Havertz'), idOf('Bukayo Saka')])

describe('gridOf', () => {
  const rows = gridOf(save, formationId)
  const amc = rows.find((r) => r.code === 'AMC')!

  it('has a row per position in the formation’s order, a cell per configured rank', () => {
    expect(rows.map((r) => r.code)).toEqual([
      'GK',
      'DL',
      'DCL',
      'DCR',
      'DR',
      'DML',
      'DMR',
      'AML',
      'AMC',
      'AMR',
      'ST',
    ])
    expect(amc.cells).toHaveLength(2)
    expect(amc).toMatchObject({ group: 'Attacking Midfield', inPossessionRole: null })
  })

  it('names cells as a screen reader reads them, out of position marked', () => {
    expect(amc.cells.map((c) => c.name)).toEqual([
      'AMC #1, Kai Havertz, 4 first team',
      'AMC #2, Bukayo Saka, 3.5 youth, out of position',
    ])
    expect(rows[0].cells[0]).toEqual({ rank: 1, name: 'GK #1, empty', player: null })
    expect(amc.cells[1].player).toEqual({
      id: idOf('Bukayo Saka'),
      name: 'Bukayo Saka',
      ability: '3.5 Y',
      outOfPosition: true,
    })
  })
})

describe('moveCursor', () => {
  const deep = applyEdits(save, changeDepth(save, formationId, AMC, 4).edits)
  const rows = gridOf(deep, formationId)
  const amcRow = rows.findIndex((r) => r.code === 'AMC')

  it('moves by position on ↑/↓ and by rank on ←/→, stopping at the edges', () => {
    expect(moveCursor(rows, { row: 0, col: 0 }, 'ArrowUp')).toEqual({ row: 0, col: 0 })
    expect(moveCursor(rows, { row: 0, col: 0 }, 'ArrowDown')).toEqual({ row: 1, col: 0 })
    expect(moveCursor(rows, { row: rows.length - 1, col: 0 }, 'ArrowDown')).toEqual({
      row: rows.length - 1,
      col: 0,
    })
    expect(moveCursor(rows, { row: 0, col: 0 }, 'ArrowLeft')).toEqual({ row: 0, col: 0 })
    expect(moveCursor(rows, { row: 0, col: 0 }, 'ArrowRight')).toEqual({ row: 0, col: 1 })
    expect(moveCursor(rows, { row: 0, col: 1 }, 'ArrowRight')).toEqual({ row: 0, col: 1 })
  })

  it('keeps the rank a shallower row has when moving onto it', () => {
    expect(moveCursor(rows, { row: amcRow, col: 3 }, 'ArrowDown')).toEqual({
      row: amcRow + 1,
      col: 1,
    })
    expect(moveCursor(rows, { row: amcRow, col: 3 }, 'ArrowUp')).toEqual({
      row: amcRow - 1,
      col: 1,
    })
  })

  it('goes to the first and last rank on Home and End, and ignores other keys', () => {
    expect(moveCursor(rows, { row: amcRow, col: 2 }, 'Home')).toEqual({ row: amcRow, col: 0 })
    expect(moveCursor(rows, { row: amcRow, col: 0 }, 'End')).toEqual({ row: amcRow, col: 3 })
    expect(moveCursor(rows, { row: 0, col: 0 }, 'Enter')).toBeNull()
  })
})

describe('squadGroupsOf', () => {
  it('lists those not in this formation first, then those in the chart, named by seat', () => {
    const { unassigned, inChart } = squadGroupsOf(save, formationId)
    expect(unassigned.map((r) => r.label)).toEqual(['Jakub Kiwior, unassigned'])
    expect(inChart.map((r) => r.label)).toEqual(['Kai Havertz, AMC #1', 'Bukayo Saka, AMC #2'])
  })
})
