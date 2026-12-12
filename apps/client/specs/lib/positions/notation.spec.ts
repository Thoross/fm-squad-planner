import { describe, expect, it } from 'vite-plus/test'
import { formatPositions } from '#lib/positions/notation.ts'

describe('formatPositions', () => {
  it.each([
    [[], ''],
    [['GK'], 'GK'],
    [['DC', 'DCR', 'DCL'], 'D (C)'],
    [['DCR'], 'D (C)'],
    [['DCR', 'DR'], 'D (RC)'],
    [['DL', 'DR', 'DC'], 'D (RLC)'],
    [['DMR', 'DML'], 'DM'],
    [['DM', 'MC'], 'DM, M (C)'],
    [['MC', 'AMC'], 'M/AM (C)'],
    [['MCL', 'AMCR'], 'M/AM (C)'],
    [['WBR', 'MR', 'AMR'], 'WB/M/AM (R)'],
    [['DR', 'WBR'], 'D/WB (R)'],
    [['WBR', 'DM', 'MR'], 'WB (R), DM, M (R)'],
    [['DC', 'DR', 'WBR'], 'D (RC), WB (R)'],
    [['AMC', 'ST'], 'AM/ST (C)'],
    [['STL'], 'ST (C)'],
    [['AMR', 'AML', 'STR'], 'AM (RL), ST (C)'],
    [['GK', 'DC'], 'GK, D (C)'],
    [['DC', 'MC'], 'D/M (C)'],
    [['WBR', 'AMR'], 'WB/AM (R)'],
  ])('writes %j as %j', (codes, text) => {
    expect(formatPositions(codes)).toBe(text)
  })

  it('does not depend on the order the codes come in', () => {
    expect(formatPositions(['AMC', 'MCR', 'DR', 'DCL'])).toBe(
      formatPositions(['DCL', 'DR', 'MCR', 'AMC']),
    )
  })

  it('ignores a code the catalogue does not define', () => {
    expect(formatPositions(['DMC', 'DC'])).toBe('D (C)')
  })
})
