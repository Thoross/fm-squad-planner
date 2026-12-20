import { describe, expect, it } from 'vite-plus/test'
import { coveredCount, squadGroupsOf } from '#lib/depth-chart/grid.ts'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([
  ['Kai Havertz', ['AMC'], { current_ability_stars: 4 }],
  ['Bukayo Saka', ['AMR'], { current_ability_stars: 3.5, current_ability_scale: 'youth' }],
  ['Jakub Kiwior', ['DC']],
  ['Ben White', ['DR'], { ownership: 'loaned_out' }],
])
const { formationId, at, idOf } = squad
const AMC = at('AMC').id
const save = slotted(squad.save, AMC, [idOf('Kai Havertz'), idOf('Bukayo Saka')])

describe('squadGroupsOf', () => {
  it('lists those not in this formation first, then those in the chart, named by seat', () => {
    const { unassigned, inChart } = squadGroupsOf(save, formationId)
    expect(unassigned.map((r) => r.label)).toEqual([
      'Jakub Kiwior, unassigned',
      'Ben White, unassigned',
    ])
    expect(inChart.map((r) => r.label)).toEqual(['Kai Havertz, AMC #1', 'Bukayo Saka, AMC #2'])
  })
})

describe('coveredCount', () => {
  it('counts the positions with someone available, not one only loaned out', () => {
    const DR = at('DR').id
    expect(coveredCount(save, formationId)).toBe(1)
    expect(coveredCount(slotted(save, DR, [idOf('Ben White')]), formationId)).toBe(1)
    expect(coveredCount(slotted(save, DR, [idOf('Jakub Kiwior')]), formationId)).toBe(2)
  })
})
