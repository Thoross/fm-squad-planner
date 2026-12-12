// Depth risk (ADR 0012): every rule and how they combine, over plain fixtures.
import { describe, expect, it } from 'vite-plus/test'
import {
  ENTITY_SCHEMAS,
  type DepthSlot,
  type FormationPosition,
  type Player,
} from '@thoross/fm-squad-planner-shared'
import {
  depthRisk,
  formationSlice,
  groupByPosition,
  type Finding,
  type FormationSlice,
} from '#lib/depth-risk/depth-risk.ts'
import { id } from '#specs/fixtures/utils.ts'
import { newSave } from '#specs/fixtures/newSave.ts'

const CLUB = id()
const FORMATION = id()

type PlayerFields = Partial<
  Pick<
    Player,
    'age' | 'ownership' | 'availability' | 'current_ability_stars' | 'current_ability_scale'
  >
>

/** A 28-year-old, owned, available, first-team 3★ unless told otherwise. */
function player(name: string, fields: PlayerFields = {}): Player {
  return ENTITY_SCHEMAS.player.parse({
    id: id(),
    club_id: CLUB,
    name,
    age: 28,
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 5,
    ...fields,
  })
}

function position(code: string, sort_order: number, group = 'Defender'): FormationPosition {
  return ENTITY_SCHEMAS.formation_position.parse({
    id: id(),
    formation_id: FORMATION,
    slot_code: code,
    position_group: group,
    depth: 2,
    sort_order,
  })
}

const slots = (where: FormationPosition, players: readonly Player[]): DepthSlot[] =>
  players.map((p, index) =>
    ENTITY_SCHEMAS.depth_slot.parse({
      id: id(),
      formation_position_id: where.id,
      player_id: p.id,
      rank: index + 1,
    }),
  )

/** One position holding `players`, rank 1 first. */
function one(players: readonly Player[], where = position('DC', 0)): FormationSlice {
  return { positions: [where], depth_slots: slots(where, players), players: [...players] }
}

/** The kinds found, with the fields that matter to the case. */
const findings = (slice: FormationSlice) => depthRisk(slice)

describe('depth risk, the critical findings', () => {
  it('finds nobody assigned, whatever the configured depth', () => {
    const where = position('DC', 0)
    expect(findings(one([], where))).toEqual([
      {
        key: `${where.id}:no_players`,
        formation_position_id: where.id,
        severity: 'critical',
        kind: 'no_players',
      },
    ])
  })

  it('finds everyone loaned out, and nothing else for that position', () => {
    const where = position('DC', 0)
    const old = player('Old', { age: 34, ownership: 'loaned_out', availability: 'injured' })
    const other = player('Other', { ownership: 'loaned_out' })
    expect(findings(one([old, other], where))).toEqual([
      {
        key: `${where.id}:all_loaned_out`,
        formation_position_id: where.id,
        severity: 'critical',
        kind: 'all_loaned_out',
      },
    ])
  })
})

describe('depth risk, no backup', () => {
  it('finds a lone starter, even at a configured depth of 1', () => {
    const where = { ...position('DC', 0), depth: 1 }
    const lone = player('Lone')
    expect(findings(one([lone], where))).toEqual([
      {
        key: `${where.id}:no_backup`,
        formation_position_id: where.id,
        severity: 'warning',
        kind: 'no_backup',
        player_id: lone.id,
        loaned_out_count: 0,
      },
    ])
  })

  it('counts the others who are loaned out', () => {
    const lone = player('Lone')
    const away = [
      player('Away 1', { ownership: 'loaned_out' }),
      player('Away 2', { ownership: 'loaned_out' }),
    ]
    expect(findings(one([lone, ...away]))).toMatchObject([
      { kind: 'no_backup', player_id: lone.id, loaned_out_count: 2 },
    ])
  })

  it('counts a player on loan to the club as cover', () => {
    expect(findings(one([player('Starter'), player('Loanee', { ownership: 'on_loan' })]))).toEqual(
      [],
    )
  })

  it('counts an injured backup as cover', () => {
    expect(findings(one([player('Starter'), player('Hurt', { availability: 'injured' })]))).toEqual(
      [],
    )
  })

  it('names the one available player when the first choice is loaned out', () => {
    const away = player('Away', { ownership: 'loaned_out' })
    const left = player('Left')
    expect(findings(one([away, left]))).toMatchObject([
      { kind: 'no_backup', player_id: left.id, loaned_out_count: 1 },
      { kind: 'first_choice_unavailable', player_id: away.id, reason: 'loaned_out' },
    ])
  })
})

describe('depth risk, an unavailable first choice', () => {
  it.each(['injured', 'long_term_absent'] as const)('finds a first choice %s', (availability) => {
    const first = player('First', { availability })
    expect(findings(one([first, player('Backup')]))).toMatchObject([
      { kind: 'first_choice_unavailable', player_id: first.id, reason: availability },
    ])
  })

  it('records loaned out when the first choice is loaned out and injured', () => {
    const first = player('First', { ownership: 'loaned_out', availability: 'injured' })
    expect(findings(one([first, player('B1'), player('B2')]))).toMatchObject([
      { kind: 'first_choice_unavailable', reason: 'loaned_out' },
    ])
  })

  it('says nothing of an injured backup', () => {
    expect(
      findings(one([player('First'), player('B', { availability: 'long_term_absent' })])),
    ).toEqual([])
  })
})

describe('depth risk, no successor', () => {
  it('finds a first choice of 30 with nobody 26 or under behind', () => {
    const where = position('DC', 0)
    const first = player('First', { age: 30 })
    expect(findings(one([first, player('Backup', { age: 27 })], where))).toEqual([
      {
        key: `${where.id}:no_successor`,
        formation_position_id: where.id,
        severity: 'warning',
        kind: 'no_successor',
        player_id: first.id,
        age: 30,
        threshold: 30,
      },
    ])
  })

  it('leaves a first choice of 29 alone', () => {
    expect(findings(one([player('First', { age: 29 }), player('Backup', { age: 31 })]))).toEqual([])
  })

  it('counts a backup of 26 as a successor', () => {
    expect(findings(one([player('First', { age: 32 }), player('Young', { age: 26 })]))).toEqual([])
  })

  it('gives goalkeepers until 33', () => {
    const keeper = position('GK', 0, 'Goalkeeper')
    const at32 = player('At 32', { age: 32 })
    expect(findings(one([at32, player('Backup', { age: 30 })], keeper))).toEqual([])
    const at33 = player('At 33', { age: 33 })
    expect(findings(one([at33, player('Backup', { age: 30 })], keeper))).toMatchObject([
      { kind: 'no_successor', player_id: at33.id, age: 33, threshold: 33 },
    ])
  })

  it('never fires when the first choice’s age is unknown', () => {
    expect(findings(one([player('First', { age: null }), player('Backup', { age: 31 })]))).toEqual(
      [],
    )
  })

  it('never counts a backup of unknown age as a successor', () => {
    expect(
      findings(one([player('First', { age: 31 }), player('Unknown', { age: null })])),
    ).toMatchObject([{ kind: 'no_successor' }])
  })

  it('counts a loaned-out youngster as a successor', () => {
    const youngster = player('Youngster', { age: 19, ownership: 'loaned_out' })
    expect(findings(one([player('First', { age: 31 }), player('Backup'), youngster]))).toEqual([])
  })

  it('goes with no backup when the ageing first choice is alone', () => {
    expect(findings(one([player('Alone', { age: 35 })]))).toMatchObject([
      { kind: 'no_backup' },
      { kind: 'no_successor', age: 35 },
    ])
  })
})

describe('depth risk, the ability drop-off', () => {
  it('finds a drop of 1.5★ to the best backup', () => {
    const where = position('DC', 0)
    const first = player('First', { current_ability_stars: 4.5 })
    const backup = player('Backup', { current_ability_stars: 3 })
    expect(findings(one([first, backup], where))).toEqual([
      {
        key: `${where.id}:ability_drop_off`,
        formation_position_id: where.id,
        severity: 'warning',
        kind: 'ability_drop_off',
        player_id: first.id,
        backup_id: backup.id,
        difference: 1.5,
      },
    ])
  })

  it('leaves a drop of 1★ alone', () => {
    const first = player('First', { current_ability_stars: 4 })
    expect(findings(one([first, player('Backup', { current_ability_stars: 3 })]))).toEqual([])
  })

  it('measures against the best backup at any rank, not rank 2', () => {
    const first = player('First', { current_ability_stars: 4.5 })
    const weak = player('Weak', { current_ability_stars: 2 })
    const better = player('Better', { current_ability_stars: 3.5 })
    expect(findings(one([first, weak, better]))).toEqual([])
  })

  it('never measures against a loaned-out backup', () => {
    const first = player('First', { current_ability_stars: 4.5 })
    const away = player('Away', { current_ability_stars: 4.5, ownership: 'loaned_out' })
    const backup = player('Backup', { current_ability_stars: 2.5 })
    expect(findings(one([first, away, backup]))).toMatchObject([
      { kind: 'ability_drop_off', backup_id: backup.id, difference: 2 },
    ])
  })

  it('still measures an injured first choice, after the unavailable warning', () => {
    const first = player('First', { current_ability_stars: 4.5, availability: 'injured' })
    expect(findings(one([first, player('Backup', { current_ability_stars: 2 })]))).toMatchObject([
      { kind: 'first_choice_unavailable', reason: 'injured' },
      { kind: 'ability_drop_off', difference: 2.5 },
    ])
  })

  it('skips the drop-off for a loaned-out first choice', () => {
    const first = player('First', { current_ability_stars: 5, ownership: 'loaned_out' })
    const backups = [
      player('B1', { current_ability_stars: 2 }),
      player('B2', { current_ability_stars: 1 }),
    ]
    expect(findings(one([first, ...backups]))).toMatchObject([
      { kind: 'first_choice_unavailable', reason: 'loaned_out' },
    ])
  })

  it('skips the not-comparable note for a loaned-out first choice', () => {
    const first = player('First', { ownership: 'loaned_out' })
    const youth = [
      player('Y1', { current_ability_scale: 'youth' }),
      player('Y2', { current_ability_scale: 'youth' }),
    ]
    expect(findings(one([first, ...youth]))).toMatchObject([{ kind: 'first_choice_unavailable' }])
  })

  it('says nothing when there is no backup to compare', () => {
    expect(findings(one([player('Alone', { current_ability_stars: 5 })]))).toMatchObject([
      { kind: 'no_backup' },
    ])
  })
})

describe('depth risk, across the scale boundary', () => {
  it('notes a youth-scaled best backup behind a first-team first choice', () => {
    const where = position('DC', 0)
    const first = player('First', { current_ability_stars: 4.5 })
    const youth = player('Youth', { current_ability_stars: 1, current_ability_scale: 'youth' })
    expect(findings(one([first, youth], where))).toEqual([
      {
        key: `${where.id}:backup_not_comparable`,
        formation_position_id: where.id,
        severity: 'note',
        kind: 'backup_not_comparable',
        player_id: first.id,
        backup_id: youth.id,
      },
    ])
  })

  it('picks a first-team backup over a stronger-looking youth one', () => {
    const first = player('First', { current_ability_stars: 4.5 })
    const youth = player('Youth', { current_ability_stars: 4.5, current_ability_scale: 'youth' })
    const senior = player('Senior', { current_ability_stars: 2.5 })
    expect(findings(one([first, youth, senior]))).toMatchObject([
      { kind: 'ability_drop_off', backup_id: senior.id, difference: 2 },
    ])
  })

  it('raises nothing for a first-team backup behind a youth first choice', () => {
    const first = player('First', { current_ability_stars: 5, current_ability_scale: 'youth' })
    expect(findings(one([first, player('Senior', { current_ability_stars: 1 })]))).toEqual([])
  })

  it('compares two youth-scaled players', () => {
    const first = player('First', { current_ability_stars: 4, current_ability_scale: 'youth' })
    const backup = player('Backup', { current_ability_stars: 2, current_ability_scale: 'youth' })
    expect(findings(one([first, backup]))).toMatchObject([
      { kind: 'ability_drop_off', difference: 2 },
    ])
  })
})

describe('depth risk, combined and ordered', () => {
  it('emits every warning that applies to one position, in rule order', () => {
    const first = player('First', { age: 34, availability: 'injured', current_ability_stars: 5 })
    const away = player('Away', { ownership: 'loaned_out', age: 30 })
    const backup = player('Backup', { age: 29, current_ability_stars: 2 })
    expect(findings(one([first, away, backup])).map((f: Finding) => f.kind)).toEqual([
      'first_choice_unavailable',
      'no_successor',
      'ability_drop_off',
    ])
  })

  it('orders by the positions’ sort order, then by severity', () => {
    const gk = position('GK', 0, 'Goalkeeper')
    const dc = position('DC', 1)
    const st = position('ST', 2, 'Striker')
    const keeper = player('Keeper', { current_ability_stars: 4 })
    const youth = player('Youth', { current_ability_scale: 'youth' })
    const old = player('Old', { age: 31 })
    const slice: FormationSlice = {
      // Out of order on purpose: sort order wins, not the array.
      positions: [st, dc, gk],
      depth_slots: [...slots(gk, [keeper, youth]), ...slots(st, [old])],
      players: [keeper, youth, old],
    }
    expect(depthRisk(slice).map((f) => f.key)).toEqual([
      `${gk.id}:backup_not_comparable`,
      `${dc.id}:no_players`,
      `${st.id}:no_backup`,
      `${st.id}:no_successor`,
    ])
  })

  it('puts a warning before a note within one position', () => {
    const first = player('First', { age: 33 })
    const youth = player('Youth', { age: 30, current_ability_scale: 'youth' })
    expect(findings(one([first, youth])).map((f) => f.severity)).toEqual(['warning', 'note'])
  })

  it('groups findings by position for the chart', () => {
    const gk = position('GK', 0, 'Goalkeeper')
    const dc = position('DC', 1)
    const slice: FormationSlice = { positions: [gk, dc], depth_slots: [], players: [] }
    const grouped = groupByPosition(depthRisk(slice))
    expect([...grouped.keys()]).toEqual([gk.id, dc.id])
    expect(grouped.get(dc.id)).toMatchObject([{ kind: 'no_players' }])

    const lone = player('Lone', { age: 34 })
    const both = groupByPosition(depthRisk(one([lone], gk)))
    expect(both.get(gk.id)?.map((f) => f.kind)).toEqual(['no_backup', 'no_successor'])
  })
})

describe('a formation’s slice', () => {
  it('holds its positions in order, their slots and its club’s players alone', () => {
    const save = newSave()
    const club = save.clubs[0]
    const formation = ENTITY_SCHEMAS.formation.parse({ id: id(), club_id: club.id, name: '4-4-2' })
    const other = ENTITY_SCHEMAS.formation.parse({ id: id(), club_id: club.id, name: '3-5-2' })
    const second = { ...position('ST', 1), formation_id: formation.id }
    const first = { ...position('GK', 0, 'Goalkeeper'), formation_id: formation.id }
    const elsewhere = { ...position('DC', 0), formation_id: other.id }
    const mine = { ...player('Mine'), club_id: club.id }
    const theirs = player('At Another Club')
    save.formations = [formation, other]
    save.formation_positions = [second, first, elsewhere]
    save.players = [mine, theirs]
    save.depth_slots = [...slots(first, [mine]), ...slots(elsewhere, [mine])]

    const slice = formationSlice(save, formation.id)

    expect(slice.positions.map((p) => p.id)).toEqual([first.id, second.id])
    expect(slice.depth_slots.map((s) => s.formation_position_id)).toEqual([first.id])
    expect(slice.players.map((p) => p.id)).toEqual([mine.id])
  })
})
