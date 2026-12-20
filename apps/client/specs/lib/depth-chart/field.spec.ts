import { describe, expect, it } from 'vite-plus/test'
import { POSITION_GROUPS, SLOT_CODES } from '@thoross/fm-squad-planner-shared/catalogue'
import { GROUP_STYLE, pitchMove, pitchOf, SLOT_NAMES } from '#lib/depth-chart/field.ts'
import { chartSave } from './testing/chart-save'

describe('the group styles', () => {
  it('give every position group a band and a shape', () => {
    expect(Object.keys(GROUP_STYLE).sort()).toEqual([...POSITION_GROUPS].sort())
  })

  it('name every slot code', () => {
    expect(Object.keys(SLOT_NAMES).sort()).toEqual([...SLOT_CODES].sort())
  })

  it('never give two groups in one band the same shape', () => {
    const pairs = Object.values(GROUP_STYLE).map(({ band, shape }) => `${band}:${shape}`)
    expect(new Set(pairs).size).toBe(pairs.length)
  })
})

describe('pitchOf', () => {
  const squad = chartSave([])
  const lines = pitchOf(squad.save, squad.formationId)

  it('lays a 4-2-3-1 out in lines, attack first, empty rows dropped', () => {
    expect(lines.map((line) => line.map((spot) => spot.code).join(' '))).toEqual([
      'ST',
      'AML AMC AMR',
      'DML DMR',
      'DL DCL DCR DR',
      'GK',
    ])
  })

  it('gives each position its group’s band', () => {
    expect(lines[1][2]).toEqual({
      positionId: squad.at('AMR').id,
      code: 'AMR',
      band: 'attack',
      track: 13,
    })
    expect(lines[4][0].band).toBe('keeper')
  })

  it('places each position in its column, side-of-centre ones moved in when the centre is empty', () => {
    expect(lines.map((line) => line.map((spot) => spot.track))).toEqual([
      [7],
      [1, 7, 13],
      [5, 9],
      [1, 5, 9, 13],
      [7],
    ])
  })
})

describe('pitchMove', () => {
  const squad = chartSave([])
  const lines = pitchOf(squad.save, squad.formationId)
  const move = (code: string, key: string) => {
    const to = pitchMove(lines, squad.at(code).id, key)
    return to === null ? null : lines.flat().find((spot) => spot.positionId === to)!.code
  }

  it('moves along a line, staying put at its ends', () => {
    expect(move('AMC', 'ArrowLeft')).toBe('AML')
    expect(move('AMC', 'ArrowRight')).toBe('AMR')
    expect(move('AML', 'ArrowLeft')).toBe('AML')
    expect(move('AMR', 'ArrowRight')).toBe('AMR')
  })

  it('moves between lines to the card nearest where this one sits, a tie going left', () => {
    expect(move('ST', 'ArrowDown')).toBe('AMC')
    expect(move('AMR', 'ArrowDown')).toBe('DMR')
    expect(move('AMC', 'ArrowDown')).toBe('DML')
    expect(move('DMR', 'ArrowDown')).toBe('DCR')
    expect(move('DL', 'ArrowUp')).toBe('DML')
    expect(move('DCL', 'ArrowDown')).toBe('GK')
    expect(move('GK', 'ArrowUp')).toBe('DCL')
  })

  it('stays put past the top and the bottom line', () => {
    expect(move('ST', 'ArrowUp')).toBe('ST')
    expect(move('GK', 'ArrowDown')).toBe('GK')
  })

  it('goes to the first and last card on Home and End, and ignores other keys', () => {
    expect(move('DL', 'Home')).toBe('ST')
    expect(move('ST', 'End')).toBe('GK')
    expect(move('ST', 'Enter')).toBeNull()
    expect(move('ST', 'Delete')).toBeNull()
  })
})
