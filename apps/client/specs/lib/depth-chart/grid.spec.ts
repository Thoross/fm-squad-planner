import { describe, expect, it } from 'vite-plus/test'
import { squadGroupsOf } from '#lib/depth-chart/grid.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Kai Havertz', ['AMC'], { current_ability_stars: 4 }],
  ['Bukayo Saka', ['AMR'], { current_ability_stars: 3.5, current_ability_scale: 'youth' }],
  ['Jakub Kiwior', ['DC']],
])
const { formationId, at, idOf } = squad
const AMC = at('AMC').id
const save = slotted(squad.save, AMC, [idOf('Kai Havertz'), idOf('Bukayo Saka')])

describe('squadGroupsOf', () => {
  it('lists those not in this formation first, then those in the chart, named by seat', () => {
    const { unassigned, inChart } = squadGroupsOf(save, formationId)
    expect(unassigned.map((r) => r.label)).toEqual(['Jakub Kiwior, unassigned'])
    expect(inChart.map((r) => r.label)).toEqual(['Kai Havertz, AMC #1', 'Bukayo Saka, AMC #2'])
  })
})
