// The Depth risk card's summary line, as Figma words it (FA 19).
import { describe, expect, it } from 'vite-plus/test'
import type { Finding, Severity } from '#lib/depth-risk/depth-risk.ts'
import { riskSummary } from '#lib/depth-risk/words.ts'

/** A finding at `position`; the summary reads only these two fields. */
const at = (position: string, severity: Severity) =>
  ({ formation_position_id: position, severity }) as Finding

describe('riskSummary', () => {
  it('says so when there are none', () => {
    expect(riskSummary([], 11)).toBe('No depth risks in this formation.')
  })

  it('counts each severity, then the positions with no risk', () => {
    const findings = [
      at('ST', 'critical'),
      at('DL', 'warning'),
      at('DL', 'warning'),
      at('DR', 'warning'),
      at('MC', 'note'),
    ]
    expect(riskSummary(findings, 11)).toBe(
      '1 critical · 3 warnings · 1 note. 7 positions have no risk. Select a finding to open its position.',
    )
  })

  it('leaves out a severity with none, and the no-risk clause when every position has one', () => {
    expect(riskSummary([at('GK', 'note'), at('GK', 'note')], 1)).toBe(
      '2 notes. Select a finding to open its position.',
    )
  })
})
