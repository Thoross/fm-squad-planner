// The open tab's depth-risk findings, worded (spec stories 78–83), in real Chromium.
import { page } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import '../../../src/routes/layout.css'
import DepthRiskFindings from '#lib/depth-risk/DepthRiskFindings.svelte'
import { chartSave, slotted } from '../depth-chart/testing/chart-save'

const findings = () =>
  [...document.querySelectorAll('dd')].map((dd) => dd.textContent?.replace(/\s+/g, ' ').trim())

/** The 4-2-3-1 with every position but `kept` filled by `Filler` and `Cover`. */
function chart(
  squad: Parameters<typeof chartSave>[0],
  fill: (c: ReturnType<typeof chartSave>) => SaveBundle,
) {
  const built = chartSave([['Filler', [], { age: 24 }], ['Cover', [], { age: 24 }], ...squad])
  let save = fill(built)
  const filled = new Set(save.depth_slots.map((s) => s.formation_position_id))
  for (const position of save.formation_positions) {
    if (!filled.has(position.id)) {
      save = slotted(save, position.id, [built.idOf('Filler'), built.idOf('Cover')])
    }
  }
  render(DepthRiskFindings, { save, formationId: built.formationId })
  return built
}

describe('the depth-risk findings', () => {
  it('say so when there are none', async () => {
    chart([], ({ save }) => save)
    await expect.element(page.getByText('No depth risks in this formation.')).toBeVisible()
    expect(findings()).toEqual([])
  })

  it('word the critical findings under their position', async () => {
    chart([['Away', [], { ownership: 'loaned_out' }]], ({ save, at, idOf }) =>
      slotted(save, at('ST').id, [idOf('Away')]),
    )
    await expect.element(page.getByRole('heading', { name: 'Depth risk' })).toBeVisible()
    expect(findings()).toEqual(['Critical: Everyone assigned is loaned out.'])
    expect(document.querySelector('dt')?.textContent).toBe('ST')
  })

  it('word an empty position', () => {
    const built = chartSave([])
    render(DepthRiskFindings, { save: built.save, formationId: built.formationId })
    expect(findings()[0]).toBe('Critical: Nobody is assigned.')
    expect(findings()).toHaveLength(11)
  })

  it('word no backup, with and without the loaned-out count', () => {
    chart(
      [
        ['Lone', [], { age: 24 }],
        ['Solo', [], { age: 24 }],
        ['Away 1', [], { ownership: 'loaned_out' }],
        ['Away 2', [], { ownership: 'loaned_out' }],
      ],
      ({ save, at, idOf }) =>
        slotted(
          slotted(slotted(save, at('GK').id, [idOf('Lone')]), at('DL').id, [
            idOf('Solo'),
            idOf('Away 1'),
          ]),
          at('DR').id,
          [idOf('Cover'), idOf('Away 1'), idOf('Away 2')],
        ),
    )
    expect(findings()).toEqual([
      'Warning: No backup for Lone.',
      'Warning: No backup for Solo: 1 other is loaned out.',
      'Warning: No backup for Cover: 2 others are loaned out.',
    ])
  })

  it('word an unavailable first choice, for each reason', () => {
    chart(
      [
        ['Hurt', [], { age: 24, availability: 'injured' }],
        ['Absent', [], { age: 24, availability: 'long_term_absent' }],
        ['Gone', [], { age: 24, ownership: 'loaned_out' }],
      ],
      ({ save, at, idOf }) =>
        slotted(
          slotted(slotted(save, at('GK').id, [idOf('Hurt'), idOf('Cover')]), at('DL').id, [
            idOf('Absent'),
            idOf('Cover'),
          ]),
          at('DR').id,
          [idOf('Gone'), idOf('Cover'), idOf('Filler')],
        ),
    )
    expect(findings()).toEqual([
      'Warning: First choice Hurt is injured.',
      'Warning: First choice Absent is out long-term.',
      'Warning: First choice Gone is loaned out.',
    ])
  })

  it('word no successor, the drop-off and the not-comparable note', () => {
    chart(
      [
        ['Veteran', [], { age: 31 }],
        ['Older', [], { age: 29 }],
        ['Star', [], { age: 24, current_ability_stars: 4.5 }],
        ['Kid', [], { age: 17, current_ability_scale: 'youth' }],
      ],
      ({ save, at, idOf }) =>
        slotted(
          slotted(slotted(save, at('DL').id, [idOf('Veteran'), idOf('Older')]), at('DR').id, [
            idOf('Star'),
            idOf('Filler'),
          ]),
          at('ST').id,
          [idOf('Cover'), idOf('Kid')],
        ),
    )
    expect(findings()).toEqual([
      'Warning: Veteran is 31, and nobody 26 or under is behind them.',
      'Warning: Filler, the best backup, is 1.5★ below Star.',
      'Note: Kid, the best backup, is youth-scaled, so can’t be compared with Cover.',
    ])
  })
})
