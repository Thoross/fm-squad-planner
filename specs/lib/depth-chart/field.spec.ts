import { describe, expect, it } from 'vitest'
import { POSITION_GROUPS } from '@thoross/fm-squad-planner-shared/catalogue'
import { fieldOf, GROUP_STYLE } from '#lib/depth-chart/field.ts'
import { chartSave, slotted } from './testing/chart-save'

describe('the field view’s group styles', () => {
  it('give every position group a band and a shape', () => {
    expect(Object.keys(GROUP_STYLE).sort()).toEqual([...POSITION_GROUPS].sort())
  })

  it('never give two groups in one band the same shape', () => {
    const pairs = Object.values(GROUP_STYLE).map(({ band, shape }) => `${band}:${shape}`)
    expect(new Set(pairs).size).toBe(pairs.length)
  })
})

describe('fieldOf', () => {
  const squad = chartSave([['Bukayo Saka', ['AMR']]])

  it('lays a 4-2-3-1 out as the pitch, attack on top, empty rows dropped', () => {
    const rows = fieldOf(squad.save, squad.formationId)
    expect(rows.map((row) => row.map((spot) => spot?.code ?? '·').join(' '))).toEqual([
      '· · ST · ·',
      'AML · AMC · AMR',
      '· DML · DMR ·',
      'DL DCL · DCR DR',
      '· · GK · ·',
    ])
  })

  it('draws each position in its group’s style, with the first choice’s name', () => {
    const save = slotted(squad.save, squad.at('AMR').id, [squad.idOf('Bukayo Saka')])
    const amr = fieldOf(save, squad.formationId)[1][4]
    expect(amr).toEqual({
      positionId: squad.at('AMR').id,
      code: 'AMR',
      group: 'Winger',
      band: 'attack',
      shape: 'diamond',
      first: 'Bukayo Saka',
    })
    expect(fieldOf(save, squad.formationId)[0][2]!.first).toBeNull()
  })
})
