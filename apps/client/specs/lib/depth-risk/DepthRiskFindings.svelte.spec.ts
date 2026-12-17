// The open tab's depth-risk findings, worded (spec stories 78–83) and drawn as
// one Finding row each (ADR 0029 §4), in real Chromium.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { flushSync } from 'svelte'
import { render } from 'vitest-browser-svelte'
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import '../../../src/routes/layout.css'
import DepthRiskFindings from '#lib/depth-risk/DepthRiskFindings.svelte'
import { depthRisk, formationSlice } from '#lib/depth-risk/depth-risk.ts'
import { chartSave, slotted } from '../depth-chart/testing/chart-save'

/**
 * Each row as `Warning: DL No backup for Lone.`: the badge's name, then the
 * row's words, every finding shown first.
 */
const findings = () =>
  (showAll(), page)
    .getByRole('region', { name: 'Depth risk' })
    .getByRole('button')
    .elements()
    .filter((row) => row.querySelector('[data-slot="depth-badge"]') !== null)
    .map((row) => {
      const badge = row.querySelector('[data-slot="depth-badge"]')!.getAttribute('aria-label')
      return `${badge}: ${row.lastElementChild!.textContent!.replace(/\s+/g, ' ').trim()}`
    })

const onselect = vi.fn()

/** Open every finding, if the card is showing only the worst. */
function showAll(): void {
  const button = page.getByRole('button', { name: /^Show all \d+$/ }).query()
  ;(button as HTMLElement | null)?.click()
  flushSync()
}

async function show(save: SaveBundle, formationId: string, emptySquad = false) {
  const slice = formationSlice(save, formationId)
  const found = emptySquad ? [] : depthRisk(slice)
  await render(DepthRiskFindings, {
    save,
    findings: found,
    positions: slice.positions.length,
    emptySquad,
    onselect,
  })
}

/** The 4-2-3-1 with every position but `kept` filled by `Filler` and `Cover`. */
async function chart(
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
  await show(save, built.formationId)
  return built
}

describe('the depth-risk findings', () => {
  it('say so when there are none', async () => {
    await chart([], ({ save }) => save)
    await expect.element(page.getByText('No depth risks in this formation.')).toBeVisible()
    expect(findings()).toEqual([])
  })

  it('word the critical findings under their position', async () => {
    await chart([['Away', [], { ownership: 'loaned_out' }]], ({ save, at, idOf }) =>
      slotted(save, at('ST').id, [idOf('Away')]),
    )
    await expect.element(page.getByRole('heading', { name: 'Depth risk' })).toBeVisible()
    expect(findings()).toEqual(['Critical: ST Everyone assigned is loaned out.'])
  })

  it('word an empty position', async () => {
    const built = chartSave([])
    await show(built.save, built.formationId)
    expect(findings()[0]).toBe('Critical: GK Nobody is assigned.')
    expect(findings()).toHaveLength(11)
  })

  it('word no backup, with and without the loaned-out count', async () => {
    await chart(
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
      'Warning: GK No backup for Lone.',
      'Warning: DL No backup for Solo: 1 other is loaned out.',
      'Warning: DR No backup for Cover: 2 others are loaned out.',
    ])
  })

  it('word an unavailable first choice, for each reason', async () => {
    await chart(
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
      'Warning: GK First choice Hurt is injured.',
      'Warning: DL First choice Absent is out long-term.',
      'Warning: DR First choice Gone is loaned out.',
    ])
  })

  it('word no successor, the drop-off and the not-comparable note', async () => {
    await chart(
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
      'Warning: DL Veteran is 31, and nobody 26 or under is behind them.',
      'Warning: DR Filler, the best backup, is 1.5★ below Star.',
      'Note: ST Kid, the best backup, is youth-scaled, so can’t be compared with Cover.',
    ])
  })

  it('count findings by severity, then the positions with no risk', async () => {
    const built = chartSave([['Lone', [], { age: 34 }]])
    await show(slotted(built.save, built.at('GK').id, [built.idOf('Lone')]), built.formationId)
    // GK has two warnings, and each other position one critical.
    await expect
      .element(page.getByText('10 critical · 2 warnings. Select a finding to open its position.'))
      .toBeVisible()
  })

  it('count the positions with no risk', async () => {
    await chart([['Lone', [], { age: 24 }]], ({ save, at, idOf }) =>
      slotted(save, at('GK').id, [idOf('Lone')]),
    )
    await expect
      .element(
        page.getByText(
          '1 warning. 10 positions have no risk. Select a finding to open its position.',
        ),
      )
      .toBeVisible()
  })

  it('hand a clicked finding’s position to the screen', async () => {
    const built = chartSave([])
    await show(built.save, built.formationId)
    await page.getByRole('button', { name: /DL Nobody is assigned/ }).click()
    expect(onselect).toHaveBeenCalledWith(built.at('DL').id)
  })

  it('say only that findings will come, for an empty squad', async () => {
    const built = chartSave([])
    await show(built.save, built.formationId, true)
    await expect
      .element(
        page
          .getByRole('region', { name: 'Depth risk' })
          .getByText(
            'No players yet, so every position is empty. Findings appear here once the squad is in.',
          ),
      )
      .toBeVisible()
    expect(findings()).toEqual([])
  })
})
