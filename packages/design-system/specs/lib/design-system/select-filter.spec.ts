import { describe, expect, it } from 'vite-plus/test'
import { filterOptions, fold, type SelectOption } from '#lib/design-system/select-filter.ts'

const squad: SelectOption[] = [
  { key: 'p0', label: 'Martin Ødegaard' },
  { key: 'p1', label: 'Gabriel Magalhães' },
  { key: 'p2', label: 'Gabriel Martinelli' },
  { key: 'p3', label: 'Gabriel Jesus' },
  { key: 'p4', label: 'Declan Rice' },
]

const keys = (options: readonly SelectOption[]) => options.map((option) => option.key)

describe('fold', () => {
  it('ignores case and strips combining marks', () => {
    expect(fold('MAGALHÃES')).toBe('magalhaes')
    expect(fold('Müller Çelik')).toBe('muller celik')
  })

  it('folds the letters that have no decomposition by hand', () => {
    expect(fold('Ø ø Æ æ ß ẞ Ł ł Đ đ')).toBe('o o ae ae ss ss l l d d')
  })
})

describe('filterOptions', () => {
  it('keeps every option, in order, for empty or blank text', () => {
    expect(keys(filterOptions(squad, ''))).toEqual(['p0', 'p1', 'p2', 'p3', 'p4'])
    expect(keys(filterOptions(squad, '   '))).toEqual(['p0', 'p1', 'p2', 'p3', 'p4'])
  })

  it('matches substrings, ignoring case and folding diacritics', () => {
    expect(keys(filterOptions(squad, 'ode'))).toEqual(['p0'])
    expect(keys(filterOptions(squad, 'MAGALHAES'))).toEqual(['p1'])
  })

  it('needs every token, in any order', () => {
    expect(keys(filterOptions(squad, 'mar gab'))).toEqual(['p2'])
    expect(keys(filterOptions(squad, 'jesus gab'))).toEqual(['p3'])
  })

  it('searches the detail and the search terms as well as the label', () => {
    const roles: SelectOption[] = [
      { key: 'cb::Ball-Playing Defender', label: 'Ball-Playing Defender', detail: 'Centre-back' },
      { key: 'st::Advanced Forward', label: 'Advanced Forward', detail: 'Striker', search: 'AF' },
    ]
    expect(keys(filterOptions(roles, 'centre'))).toEqual(['cb::Ball-Playing Defender'])
    expect(keys(filterOptions(roles, 'af'))).toEqual(['st::Advanced Forward'])
  })

  it('puts label-prefix matches first and keeps catalogue order otherwise', () => {
    const options: SelectOption[] = [
      { key: 'a', label: 'Jesus Navas' },
      { key: 'b', label: 'Gabriel Jesus' },
      { key: 'c', label: 'Jesse Lingard' },
      { key: 'd', label: 'Jesús Vallejo' },
    ]
    expect(keys(filterOptions(options, 'jes'))).toEqual(['a', 'c', 'd', 'b'])
  })

  it('ranks by label prefix whatever the spacing typed between words', () => {
    const options: SelectOption[] = [
      { key: 'x', label: 'Mark Oden' },
      { key: 'y', label: 'Oden Mark' },
    ]
    expect(keys(filterOptions(options, '  oden   mar'))).toEqual(['y', 'x'])
  })

  it('finds nothing when no option matches', () => {
    expect(filterOptions(squad, 'silas')).toEqual([])
  })
})
