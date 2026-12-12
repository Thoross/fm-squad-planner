/**
 * The nation list's promises (client ADR 0013), pinned.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { NATIONS, NATION_COUNT, isNationCode, nationOf } from '../src/catalogue/index.js'

const flagsDir = join(
  dirname(createRequire(import.meta.url).resolve('flag-icons/package.json')),
  'flags',
  '4x3',
)

describe('the nation list', () => {
  it('holds every nation it was generated with', () => {
    expect(NATIONS).toHaveLength(NATION_COUNT)
  })

  it('has no UK nation, because FM has none', () => {
    expect(isNationCode('GB')).toBe(false)
  })

  it('carries the four home nations and Kosovo', () => {
    for (const code of ['GB-ENG', 'GB-SCT', 'GB-WLS', 'GB-NIR', 'XK']) {
      expect(isNationCode(code)).toBe(true)
    }
    expect(nationOf('GB-SCT')).toMatchObject({ name: 'Scotland', short: 'SCO' })
  })

  it('gives every code a flag-icons SVG', () => {
    const missing = NATIONS.filter(
      (nation) => !existsSync(join(flagsDir, `${nation.code.toLowerCase()}.svg`)),
    )
    expect(missing.map((nation) => nation.code)).toEqual([])
  })

  it('has unique codes, and unique short labels', () => {
    expect(new Set(NATIONS.map((nation) => nation.code)).size).toBe(NATIONS.length)
    expect(new Set(NATIONS.map((nation) => nation.short)).size).toBe(NATIONS.length)
  })

  it('uses FIFA trigrammes where they differ from ISO alpha-3', () => {
    expect(nationOf('DE')?.short).toBe('GER')
    expect(nationOf('NL')?.short).toBe('NED')
    expect(nationOf('CH')?.short).toBe('SUI')
    expect(nationOf('BR')?.short).toBe('BRA')
  })

  it('keeps search aliases off the name', () => {
    expect(nationOf('CI')?.aliases).toContain('Ivory Coast')
    for (const nation of NATIONS) expect(nation.aliases).not.toContain(nation.name)
  })
})
