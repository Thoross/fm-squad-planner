import { describe, expect, it, vi } from 'vite-plus/test'
import { applyEdits, checkEdits } from '#lib/save/write-queue.ts'
import {
  ALREADY_SIGNED,
  outstandingTargets,
  sign,
  signPrefill,
  signTarget,
  today,
} from '#lib/transfers/sign.ts'
import { plannerSave, withPlan } from './testing/plan'
import { player } from '#specs/fixtures/utils.ts'

const seasonId = (save: ReturnType<typeof plannerSave>, label: string) =>
  save.seasons.find((s) => s.label === label)!.id

const centreBackSigning = (save: ReturnType<typeof plannerSave>, name = 'Marc Guéhi') => ({
  player: player(save.clubs[0]!.id, name),
  positions: ['DC'],
})

describe('the outstanding targets', () => {
  it('are the season’s unsigned targets, by priority then when added', () => {
    const save = withPlan(plannerSave(), '2027/28', {
      targets: [
        { name: 'Low first', priority: 'low' },
        { name: 'Signed', signed_at: '2027-08-14' },
        { name: 'High', priority: 'high' },
        { name: 'Medium' },
      ],
    })

    expect(outstandingTargets(save, seasonId(save, '2027/28')).map((t) => t.name)).toEqual([
      'High',
      'Medium',
      'Low first',
    ])
  })

  it('are only that season’s', () => {
    const save = withPlan(plannerSave(), '2026/27', { targets: [{ name: 'Last year' }] })

    expect(outstandingTargets(save, seasonId(save, '2027/28'))).toEqual([])
  })

  it('are none for a season with no plan', () => {
    const save = plannerSave()

    expect(outstandingTargets(save, seasonId(save, '2027/28'))).toEqual([])
  })
})

describe('the prefill', () => {
  const target = (fields: Record<string, string | null>) => ({
    name: null,
    position_group: null,
    in_possession_role: null,
    ...fields,
  })

  it('takes the name and the role', () => {
    expect(
      signPrefill(
        target({
          name: 'Marc Guéhi',
          position_group: 'Centre-Back',
          in_possession_role: 'Ball-Playing Centre-Back',
        }),
        'per_annum',
        null,
      ),
    ).toEqual({
      name: 'Marc Guéhi',
      positions: ['DC'],
      bestRole: 'Ball-Playing Centre-Back',
      wagePeriod: 'per_annum',
      contractExpiry: null,
    })
  })

  it('takes the position where the group narrows to one', () => {
    expect(signPrefill(target({ position_group: 'Striker' }), 'per_week', null).positions).toEqual([
      'ST',
    ])
    expect(
      signPrefill(target({ position_group: 'Goalkeeper' }), 'per_week', null).positions,
    ).toEqual(['GK'])
  })

  it('leaves the position empty where the group has two sides', () => {
    expect(
      signPrefill(target({ position_group: 'Full-Back' }), 'per_week', null).positions,
    ).toEqual([])
  })

  it('opens the contract expiry at the season’s end, as a target has none', () => {
    expect(
      signPrefill(target({ name: 'Marc Guéhi' }), 'per_week', '2027-06-30').contractExpiry,
    ).toBe('2027-06-30')
  })

  it('leaves everything empty for a target with neither', () => {
    expect(signPrefill(target({ name: 'Just a name' }), 'per_week', null)).toEqual({
      name: 'Just a name',
      positions: [],
      bestRole: '',
      wagePeriod: 'per_week',
      contractExpiry: null,
    })
  })

  it('opens a position-only target with no name', () => {
    expect(signPrefill(target({ position_group: 'Winger' }), 'per_week', null).name).toBe('')
  })
})

describe('signing', () => {
  const planned = () =>
    withPlan(plannerSave(), '2027/28', {
      targets: [{ name: 'Marc Guéhi', position_group: 'Centre-Back' }],
    })

  it('creates the player and marks the target signed, in one batch', () => {
    const save = planned()
    const target = save.transfer_plan_targets[0]!
    const signed = centreBackSigning(save)

    const edits = signTarget(save, target.id, signed, '2027-08-14')!

    expect(checkEdits(save, edits)).toEqual([])
    const after = applyEdits(save, edits)
    expect(after.players.map((p) => p.name)).toContain('Marc Guéhi')
    expect(after.player_positions).toContainEqual(
      expect.objectContaining({ player_id: signed.player.id, slot_code: 'DC' }),
    )
    expect(after.transfer_plan_targets[0]).toMatchObject({
      signed_at: '2027-08-14',
      signed_player_id: signed.player.id,
      name: 'Marc Guéhi',
    })
  })

  it('refuses a target already signed', () => {
    const save = planned()
    const target = save.transfer_plan_targets[0]!
    const first = centreBackSigning(save)
    const after = applyEdits(save, signTarget(save, target.id, first, '2027-08-14')!)
    const second = centreBackSigning(save, 'Marc Again')

    expect(signTarget(after, target.id, second, '2027-08-15')).toBeNull()
  })

  it('refuses a target that is gone', () => {
    const save = planned()
    const signed = centreBackSigning(save)

    expect(signTarget(save, crypto.randomUUID(), signed, '2027-08-14')).toBeNull()
  })
})

describe('signing through the save', () => {
  function signingAttempt() {
    const save = withPlan(plannerSave(), '2027/28', { targets: [{ name: 'Marc Guéhi' }] })
    const signed = centreBackSigning(save)
    const edit = vi.fn(() => ({ ok: true }) as const)
    return { save, signed, edit }
  }

  it('hands the batch to the save and returns its verdict', () => {
    const { save, signed, edit } = signingAttempt()

    const result = sign(edit, save, save.transfer_plan_targets[0]!.id, signed, '2027-08-14')

    expect(result).toEqual({ ok: true })
    expect(edit).toHaveBeenCalledWith(
      signTarget(save, save.transfer_plan_targets[0]!.id, signed, '2027-08-14'),
    )
  })

  it('refuses a signed target as the form shows a refusal, sending nothing', () => {
    const { save, signed, edit } = signingAttempt()

    const result = sign(edit, save, crypto.randomUUID(), signed)

    expect(result).toMatchObject({
      ok: false,
      reason: 'invalid',
      rejections: [{ entity: 'transfer_plan_target', path: [], message: ALREADY_SIGNED }],
    })
    expect(edit).not.toHaveBeenCalled()
  })
})

describe('today', () => {
  it('is the local calendar date', () => {
    expect(today(new Date(2027, 7, 4, 23, 30))).toBe('2027-08-04')
    expect(today(new Date(2027, 11, 31, 0, 5))).toBe('2027-12-31')
  })
})
