import { describe, expect, it } from 'vite-plus/test'
import { NATIONS } from '@thoross/fm-squad-planner-shared/catalogue'
import { flagUrl } from '#lib/nations/flags.ts'

describe('flagUrl', () => {
  it('has a flag for every nation in the catalogue', () => {
    const missing = NATIONS.filter((nation) => flagUrl(nation.code) === undefined)
    expect(missing.map((nation) => nation.code)).toEqual([])
  })

  it('names each flag by the lower-cased code', () => {
    expect(flagUrl('GB-ENG')).toMatch(/\/gb-eng(\.[\w-]+)?\.svg(\?[\w&=-]*)?$/)
    expect(flagUrl('XK')).toMatch(/\/xk(\.[\w-]+)?\.svg(\?[\w&=-]*)?$/)
  })

  it('has no flag for a code it does not know', () => {
    expect(flagUrl('ZZ')).toBeUndefined()
  })
})
