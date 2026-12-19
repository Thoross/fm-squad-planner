/**
 * A target is a name, a position, or both (client ADR 0023 §3).
 *
 * The refinement mirrors `check (name is not null or position_group is not
 * null)` on `transfer_plan_targets`, and `targetDisplay` is the one way either
 * half names a target.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vite-plus/test'
import { SHARED_PACKAGE_VERSION, targetDisplay } from '../src/index.js'
import { validateRecord, validateSaveBundle } from '../src/validation/index.js'
import { ids, soundSave } from './fixtures/save.js'

const target = { id: ids.target, plan_id: ids.plan }

it('requires a signing date when a target links to a player', () => {
  const signed = { ...target, name: 'A Striker', signed_player_id: ids.keeper }
  const result = validateRecord('transfer_plan_target', signed)
  expect(result.rejections).toMatchObject([{ rule: 'shape', path: ['signed_at'] }])
  expect(validateRecord('transfer_plan_target', { ...signed, signed_at: '2027-01-15' }).ok).toBe(
    true,
  )
})

describe('a target needs a name or a position, or both', () => {
  it('accepts a name alone', () => {
    const result = validateRecord('transfer_plan_target', { ...target, name: 'A Striker' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.position_group).toBeNull()
  })

  it('accepts a position alone, with the name defaulting to null', () => {
    const result = validateRecord('transfer_plan_target', {
      ...target,
      position_group: 'Centre-Back',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.name).toBeNull()
  })

  it('trims a name, and stores blank text as null', () => {
    const named = validateRecord('transfer_plan_target', { ...target, name: '  A Striker ' })
    expect(named.ok && named.value.name).toBe('A Striker')

    const blank = validateRecord('transfer_plan_target', {
      ...target,
      name: '   ',
      position_group: 'Striker',
    })
    expect(blank.ok && blank.value.name).toBeNull()
  })

  it.each([
    ['neither field', {}],
    ['a null name and no group', { name: null }],
    ['a blank name and no group', { name: '  ' }],
    ['a role without a group', { in_possession_role: 'Poacher' }],
  ])('rejects %s, on the name path', (_, fields) => {
    const result = validateRecord('transfer_plan_target', { ...target, ...fields })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.rejections).toEqual([
      expect.objectContaining({
        entity: 'transfer_plan_target',
        id: ids.target,
        rule: 'shape',
        path: ['name'],
        message: 'A target needs a name or a position.',
      }),
    ])
  })
})

describe('a target may carry an expected wage, an amount and its period (client ADR 0030 §1)', () => {
  const named = { ...target, name: 'A Striker' }

  it('defaults to no expectation, null and null', () => {
    const result = validateRecord('transfer_plan_target', named)
    expect(
      result.ok && [result.value.expected_wage_amount, result.value.expected_wage_period],
    ).toEqual([null, null])
  })

  it.each([
    ['an amount and a period', 3500, 'per_week'],
    ['0, a real wage and not null', 0, 'per_annum'],
  ])('accepts %s', (_, amount, period) => {
    const result = validateRecord('transfer_plan_target', {
      ...named,
      expected_wage_amount: amount,
      expected_wage_period: period,
    })
    expect(result.ok && result.value.expected_wage_amount).toBe(amount)
  })

  it.each([
    ['an amount without a period', { expected_wage_amount: 3500 }],
    ['a period without an amount', { expected_wage_period: 'per_week' }],
  ])('rejects %s, on the amount path', (_, fields) => {
    const result = validateRecord('transfer_plan_target', { ...named, ...fields })
    expect(!result.ok && result.rejections).toEqual([
      expect.objectContaining({
        rule: 'shape',
        path: ['expected_wage_amount'],
        message: 'An expected wage needs both an amount and a period.',
      }),
    ])
  })

  it('rejects a negative amount', () => {
    const result = validateRecord('transfer_plan_target', {
      ...named,
      expected_wage_amount: -1,
      expected_wage_period: 'per_week',
    })
    expect(result.ok).toBe(false)
  })
})

describe('targetDisplay', () => {
  it('is the name, when there is one — the role is not appended to it', () => {
    expect(
      targetDisplay({
        name: 'A Striker',
        position_group: 'Striker',
        in_possession_role: 'Poacher',
      }),
    ).toBe('A Striker')
  })

  it('is the group and the role, when there is no name', () => {
    expect(
      targetDisplay({
        name: null,
        position_group: 'Centre-Back',
        in_possession_role: 'Ball-Playing Centre-Back',
      }),
    ).toBe('Centre-Back · Ball-Playing Centre-Back')
  })

  it('is the group alone, when there is no name and no role', () => {
    expect(
      targetDisplay({ name: null, position_group: 'Centre-Back', in_possession_role: null }),
    ).toBe('Centre-Back')
  })

  it('treats a blank name as no name', () => {
    expect(targetDisplay({ name: ' ', position_group: 'Striker', in_possession_role: null })).toBe(
      'Striker',
    )
  })

  it('still returns text for a record that has not been validated', () => {
    expect(targetDisplay({ name: null, position_group: null, in_possession_role: null })).toBe(
      'Unnamed target',
    )
  })
})

describe('a nameless target is labelled by its position in rejections', () => {
  it('in Group A', () => {
    const result = validateRecord('transfer_plan_target', {
      ...target,
      position_group: 'Striker',
      in_possession_role: 'Poacher',
      priority: 'urgent',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.rejections[0]?.label).toBe('Striker · Poacher')
  })

  it('in Group B', () => {
    const save = soundSave()
    save.transfer_plan_targets[0]!.name = null
    save.transfer_plan_targets[0]!.in_possession_role = 'Sweeper Keeper'
    const found = validateSaveBundle(save)
    expect(found).toEqual([
      expect.objectContaining({
        rule: 'role_not_valid_for_position',
        label: 'Striker · Sweeper Keeper',
      }),
    ])
  })
})

describe('the package reports its own version', () => {
  it('matches package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version: string
    }
    expect(SHARED_PACKAGE_VERSION).toBe(pkg.version)
  })
})
