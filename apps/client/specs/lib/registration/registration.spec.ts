import type { Player } from '@thoross/fm-squad-planner-shared'
import { describe, expect, it } from 'vite-plus/test'
import { registration } from '#lib/registration/registration.ts'
import { clubRows } from '#specs/fixtures/clubRows.ts'

const { player: newPlayer, season: newSeason } = clubRows({ counts_as_foreign: false })

const ids = (players: readonly Player[]) => players.map((player) => player.id)

describe('the registered squad', () => {
  it('is every owned and on-loan player while every toggle is on', () => {
    const squad = [newPlayer('Owned'), newPlayer('On Loan', { ownership: 'on_loan' })]
    const out = newPlayer('Loaned Out', { ownership: 'loaned_out' })

    const reg = registration([...squad, out], newSeason())

    expect(reg.registered).toEqual(ids([...squad, out]))
    expect(reg.exempt).toEqual([])
    expect(reg.squad).toEqual({ limit: null, count: 3, unknown: 0, status: 'unset' })
  })

  it('leaves loaned-out players out when they do not count', () => {
    const owned = newPlayer('Owned')
    const out = newPlayer('Loaned Out', { ownership: 'loaned_out' })

    const reg = registration([owned, out], newSeason({ counts_loaned_out: false }))

    expect(reg.registered).toEqual([owned.id])
    expect(reg.exempt).toEqual([{ player_id: out.id, reasons: ['loaned_out'] }])
  })

  it('exempts each age and contract its toggle turns off, with every reason', () => {
    const senior = newPlayer('Senior', { age: 21 })
    const under21 = newPlayer('Under 21', { age: 20 })
    const under18 = newPlayer('Under 18', { age: 17, contract_type: 'youth' })
    const amateur = newPlayer('Amateur', { contract_type: 'amateur', ownership: 'loaned_out' })
    const season = newSeason({
      counts_u21: false,
      counts_u18: false,
      counts_youth_contract: false,
      counts_amateur_contract: false,
      counts_loaned_out: false,
    })

    const reg = registration([senior, under21, under18, amateur], season)

    expect(reg.registered).toEqual([senior.id])
    expect(reg.exempt).toEqual([
      { player_id: under21.id, reasons: ['u21'] },
      { player_id: under18.id, reasons: ['u21', 'u18', 'youth_contract'] },
      { player_id: amateur.id, reasons: ['amateur_contract', 'loaned_out'] },
    ])
  })

  it('exempts nobody for a toggle that is on', () => {
    const young = newPlayer('Young', { age: 17, contract_type: 'youth' })
    const amateur = newPlayer('Amateur', { contract_type: 'amateur' })

    const reg = registration([young, amateur], newSeason({ counts_u21: false }))

    expect(reg.exempt).toEqual([{ player_id: young.id, reasons: ['u21'] }])
    expect(reg.registered).toEqual([amateur.id])
  })

  it('counts a player whose age is unknown when an age toggle is off, and reports it', () => {
    const unknown = newPlayer('Unknown Age', { age: null })

    for (const season of [newSeason({ counts_u21: false }), newSeason({ counts_u18: false })]) {
      const reg = registration([unknown], season)
      expect(reg.registered).toEqual([unknown.id])
      expect(reg.unknown_age_counted).toEqual([unknown.id])
    }
  })

  it('reports no unknown age while every age counts, or when the player is exempt anyway', () => {
    const unknown = newPlayer('Unknown Age', { age: null, contract_type: 'youth' })

    expect(registration([unknown], newSeason()).unknown_age_counted).toEqual([])
    const reg = registration(
      [unknown],
      newSeason({ counts_u21: false, counts_youth_contract: false }),
    )
    expect(reg.exempt).toEqual([{ player_id: unknown.id, reasons: ['youth_contract'] }])
    expect(reg.unknown_age_counted).toEqual([])
  })
})

describe('the limits over the registered squad', () => {
  it('counts foreign players, holding unknowns apart and leaving exempt players out', () => {
    const players = [
      newPlayer('Foreign', { counts_as_foreign: true }),
      newPlayer('Domestic', { counts_as_foreign: false }),
      newPlayer('Unknown', { counts_as_foreign: null }),
      newPlayer('Exempt Foreign', { counts_as_foreign: true, age: 19 }),
      newPlayer('Exempt Unknown', { counts_as_foreign: null, age: 19 }),
    ]

    const reg = registration(players, newSeason({ counts_u21: false, foreign_player_max: 3 }))

    expect(reg.foreign).toEqual({ limit: 3, count: 1, unknown: 1, status: 'ok' })
  })

  it('counts the club-trained toward both homegrown minimums, the country-trained toward the nation', () => {
    const players = [
      newPlayer('Club', { homegrown_status: 'trained_at_club' }),
      newPlayer('Country', { homegrown_status: 'trained_in_country' }),
      newPlayer('None'),
      newPlayer('Exempt Club', { homegrown_status: 'trained_at_club', contract_type: 'youth' }),
    ]

    const reg = registration(
      players,
      newSeason({ counts_youth_contract: false, homegrown_club_min: 1, homegrown_nation_min: 2 }),
    )

    expect(reg.homegrown_club).toEqual({ limit: 1, count: 1, unknown: 0, status: 'ok' })
    expect(reg.homegrown_nation).toEqual({ limit: 2, count: 2, unknown: 0, status: 'ok' })
  })

  it('counts the loan caps over the whole club, whatever the toggles', () => {
    const players = [
      newPlayer('In', { ownership: 'on_loan', age: 19 }),
      newPlayer('Out', { ownership: 'loaned_out' }),
      newPlayer('Out Young', { ownership: 'loaned_out', age: 18 }),
    ]

    const reg = registration(players, newSeason({ counts_u21: false, counts_loaned_out: false }))

    expect(reg.registered).toEqual([])
    expect(reg.loaned_in.count).toBe(1)
    expect(reg.loaned_out.count).toBe(2)
  })
})

describe('a limit’s status', () => {
  const squadOf = (n: number, fields: Partial<Player> = {}) =>
    Array.from({ length: n }, (_, i) => newPlayer(`Player ${i}`, fields))

  it('is unset with no limit, the count still given', () => {
    expect(registration(squadOf(2), newSeason()).squad).toEqual({
      limit: null,
      count: 2,
      unknown: 0,
      status: 'unset',
    })
  })

  it.each([
    [2, 'ok'],
    [3, 'at'],
    [4, 'over'],
  ] as const)('is %s players against a maximum of 3: %s', (n, status) => {
    expect(registration(squadOf(n), newSeason({ squad_max: 3 })).squad.status).toBe(status)
  })

  it.each([
    [1, 2, 'ok'],
    [4, 0, 'at'],
    // Judged on the known count while the unknowns could all count and still fit.
    [3, 1, 'ok'],
    [3, 2, 'maybe'],
    [4, 1, 'maybe'],
    [5, 0, 'over'],
    [5, 3, 'over'],
  ] as const)(
    'is %i foreign and %i unknown against a maximum of 4: %s',
    (known, unknown, status) => {
      const players = [
        ...squadOf(known, { counts_as_foreign: true }),
        ...squadOf(unknown, { counts_as_foreign: null }),
      ]
      const reg = registration(players, newSeason({ foreign_player_max: 4 }))
      expect(reg.foreign).toEqual({ limit: 4, count: known, unknown, status })
    },
  )

  it.each([
    [1, 'under'],
    [2, 'ok'],
    [3, 'ok'],
  ] as const)('is %i club-trained against a minimum of 2: %s', (n, status) => {
    const players = squadOf(n, { homegrown_status: 'trained_at_club' })
    const reg = registration(players, newSeason({ homegrown_club_min: 2, homegrown_nation_min: 2 }))
    expect(reg.homegrown_club.status).toBe(status)
    expect(reg.homegrown_nation.status).toBe(status)
  })

  it('judges the loan caps as maximums', () => {
    const players = [
      ...squadOf(2, { ownership: 'on_loan' }),
      newPlayer('Out', { ownership: 'loaned_out' }),
    ]
    const reg = registration(players, newSeason({ loaned_in_max: 1, loaned_out_max: 1 }))
    expect(reg.loaned_in.status).toBe('over')
    expect(reg.loaned_out.status).toBe('at')
  })

  it('counts unknowns only for the foreign limit', () => {
    const reg = registration(squadOf(2, { counts_as_foreign: null }), newSeason())
    expect(
      [reg.squad, reg.homegrown_club, reg.homegrown_nation, reg.loaned_in, reg.loaned_out].map(
        (c) => c.unknown,
      ),
    ).toEqual([0, 0, 0, 0, 0])
    expect(reg.foreign.unknown).toBe(2)
  })
})
