/**
 * The catalogue's two traps, pinned.
 *
 * Both are mistakes the client map already recorded as easy to make, which is
 * why the accessor exists at all rather than consumers reading the JSON.
 */
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  BASE_POSITIONS,
  CATALOGUE_COUNTS,
  CATALOGUE_SOURCE,
  IN_POSSESSION_ROLES,
  OUT_OF_POSSESSION_ROLES,
  POSITION_GROUPS,
  SLOT_CODES,
  inPossessionRolesOf,
  baseOf,
  isBasePosition,
  isInPossessionRole,
  isOutOfPossessionRole,
  isPositionGroup,
  isSlotCode,
  outOfPossessionRolesOf,
  positionGroupOf,
  slotCodesOf,
} from '../src/catalogue/index.js'

describe('the catalogue holds what the glossary says it holds', () => {
  it('has 24 slot codes over 10 position groups', () => {
    expect(SLOT_CODES).toHaveLength(CATALOGUE_COUNTS.slotCodes)
    expect(POSITION_GROUPS).toHaveLength(CATALOGUE_COUNTS.positionGroups)
  })

  it('has 50 in-possession and 37 out-of-possession roles', () => {
    expect(IN_POSSESSION_ROLES).toHaveLength(CATALOGUE_COUNTS.inPossessionRoles)
    expect(OUT_OF_POSSESSION_ROLES).toHaveLength(CATALOGUE_COUNTS.outOfPossessionRoles)
  })

  it('defines roles for every position group, in both phases', () => {
    for (const group of POSITION_GROUPS) {
      expect(inPossessionRolesOf(group).length).toBeGreaterThan(0)
      expect(outOfPossessionRolesOf(group).length).toBeGreaterThan(0)
    }
  })

  it('maps every slot code to a group it knows', () => {
    for (const code of SLOT_CODES) {
      const group = positionGroupOf(code)
      expect(group, code).toBeDefined()
      expect(isPositionGroup(group as string)).toBe(true)
    }
  })
})

describe('invalid slot group data', () => {
  function mockSlotGroups(code: string, groups: readonly string[]) {
    vi.resetModules()
    vi.doMock('../src/catalogue/fm26-roles.json', () => ({
      default: {
        ...CATALOGUE_SOURCE,
        slotCodeToPositionGroup: { ...CATALOGUE_SOURCE.slotCodeToPositionGroup, [code]: groups },
      },
    }))
  }

  afterEach(() => {
    vi.doUnmock('../src/catalogue/fm26-roles.json')
    vi.resetModules()
  })

  it.each([{ groups: [] }, { groups: ['Goalkeeper', 'Striker'] }])(
    'refuses malformed slot group data on load ($groups)',
    async ({ groups }) => {
      mockSlotGroups('GK', groups)
      await expect(import('../src/catalogue/index.js')).rejects.toThrow(
        `catalogue: expected exactly one position group for slot code GK, got ${groups.length}`,
      )
    },
  )

  it('leaves the documented base empty when the centre belongs to a different group', async () => {
    mockSlotGroups('DCR', ['Striker'])
    const { baseOf } = await import('../src/catalogue/index.js')
    const { renderFormatDocument } = await import('../src/import-format/index.js')
    expect(baseOf('DCR')).toBeUndefined()
    expect(renderFormatDocument()).toContain('| `DCR` | Striker | `` |')
  })
})

describe('trap 1: the JSON values are single-element arrays, not strings', () => {
  it('is really an array in the source, so the unwrap is load-bearing', () => {
    expect(CATALOGUE_SOURCE.slotCodeToPositionGroup['DC']).toEqual(['Centre-Back'])
  })

  it('is unwrapped to a string by the accessor', () => {
    expect(positionGroupOf('DC')).toBe('Centre-Back')
    expect(positionGroupOf('STL')).toBe('Striker')
  })

  it('groups the sided codes together', () => {
    expect(slotCodesOf('Centre-Back')).toEqual(['DC', 'DCR', 'DCL'])
    expect(slotCodesOf('Goalkeeper')).toEqual(['GK'])
  })
})

describe('trap 2: a role is identified by (position group, name), not by name', () => {
  it('has no roles in either phase for an unknown position group', () => {
    expect(inPossessionRolesOf('Unknown group')).toEqual([])
    expect(outOfPossessionRolesOf('Unknown group')).toEqual([])
  })

  it('has fewer distinct names than roles', () => {
    const names = new Set(IN_POSSESSION_ROLES.map((role) => role.name))
    expect(names.size).toBe(CATALOGUE_COUNTS.distinctInPossessionRoleNames)
    expect(names.size).toBeLessThan(IN_POSSESSION_ROLES.length)
  })

  it('treats one name under two groups as two different roles', () => {
    // `Winger` is a role of both Wide Midfield and Winger, and they differ.
    expect(isInPossessionRole('Winger', 'Winger')).toBe(true)
    expect(isInPossessionRole('Wide Midfield', 'Winger')).toBe(true)
    // …and a name valid elsewhere is not valid everywhere.
    expect(isInPossessionRole('Goalkeeper', 'Winger')).toBe(false)
    expect(isInPossessionRole('Striker', 'Deep-Lying Playmaker')).toBe(false)
  })

  it('keeps the two phases apart', () => {
    expect(isOutOfPossessionRole('Goalkeeper', 'Sweeper Keeper')).toBe(true)
    // An out-of-possession role is not an in-possession one.
    expect(isInPossessionRole('Goalkeeper', 'Sweeper Keeper')).toBe(false)
  })

  it('knows what is not a slot code', () => {
    expect(isSlotCode('GK')).toBe(true)
    expect(isSlotCode('SW')).toBe(false)
    expect(isSlotCode('')).toBe(false)
  })
})

describe('the catalogue spells DM and ST as FM does (client ADR 0015 §4)', () => {
  it('has no DMC or STC codes', () => {
    for (const old of ['DMC', 'DMCL', 'DMCR', 'STC', 'STCL', 'STCR']) {
      expect(isSlotCode(old), old).toBe(false)
    }
  })

  it('keeps the renamed codes in their groups', () => {
    expect(slotCodesOf('Defensive Midfield')).toEqual(['DM', 'DMR', 'DML'])
    expect(slotCodesOf('Striker')).toEqual(['ST', 'STR', 'STL'])
  })
})

describe('base positions (client ADR 0015 §5)', () => {
  it('has 14, every one a slot code', () => {
    expect(BASE_POSITIONS).toHaveLength(CATALOGUE_COUNTS.basePositions)
    for (const code of BASE_POSITIONS) expect(isSlotCode(code), code).toBe(true)
  })

  it('folds every slot code into a base position of the same group', () => {
    for (const code of SLOT_CODES) {
      const base = baseOf(code)
      expect(base, code).toBeDefined()
      expect(isBasePosition(base as string), code).toBe(true)
      expect(positionGroupOf(base as string), code).toBe(positionGroupOf(code))
    }
  })

  it('folds side slots into their centre and leaves a base alone', () => {
    expect(baseOf('DCR')).toBe('DC')
    expect(baseOf('DCL')).toBe('DC')
    expect(baseOf('DMR')).toBe('DM')
    expect(baseOf('MCL')).toBe('MC')
    expect(baseOf('AMCR')).toBe('AMC')
    expect(baseOf('STL')).toBe('ST')
    expect(baseOf('WBL')).toBe('WBL')
    expect(baseOf('AML')).toBe('AML')
    expect(baseOf('SW')).toBeUndefined()
  })

  it('does not count a side slot as a base', () => {
    expect(isBasePosition('DC')).toBe(true)
    expect(isBasePosition('DCR')).toBe(false)
    expect(isBasePosition('SW')).toBe(false)
  })
})
