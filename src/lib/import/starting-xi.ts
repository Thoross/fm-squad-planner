// The starting eleven (ADR 0014 §7, ADR 0019 §§3–4): the players FM picked,
// placed at rank 1 of their slots in a formation with exactly their slot set,
// or in a new one the review proposes. A pure function of the proposal, the
// save and the review's two formation choices, like the proposal itself, so a
// reload recomputes it. Placement is the depth chart's own `placeAt`, with a
// full position growing instead of pushing anyone off: an import only adds.
import {
  FORMATION_SIZE,
  type BatchWrite,
  type Club,
  type Formation,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { chartOf } from '#lib/depth-chart/operations.ts'
import { inPosition, placeAt, type Chart, type ChartSlot } from '#lib/depth-chart/place.ts'
import { formationsOf, positionsOf } from '#lib/formations/edits.ts'
import { formationName, inReadingOrder, positionsFor } from '#lib/formations/shape.ts'
import type { Proposal, ProposedRow } from './propose.ts'

/** The review's choices about a new formation. */
export interface XiChoices {
  /** The name the user typed, or `null` to follow the slot set (ADR 0019 §4). */
  readonly name: string | null
  /** *Make this the active formation*, offered when the club already has one. */
  readonly makeActive: boolean
}

export const XI_DEFAULTS: XiChoices = { name: null, makeActive: false }

/** The review's warning when the marked players aren't a formation (§7.1). */
export const XI_INCOMPLETE = 'Starting XI incomplete: no formation placed'

/** One of the eleven. */
export interface XiPick {
  readonly index: number
  readonly name: string
  readonly slot: SlotCode
  /** The player's id, or `row:<index>` for a player this import adds. */
  readonly player: string
}

export type XiTarget =
  | { readonly kind: 'existing'; readonly formation: Formation; readonly active: boolean }
  | {
      readonly kind: 'new'
      readonly slots: readonly SlotCode[]
      /** What the set is called until the user names it. */
      readonly defaultName: string
      readonly name: string
      readonly active: boolean
      /** The club has an active formation, so becoming active is the checkbox's call. */
      readonly offerActive: boolean
    }

export type StartingXi =
  | { readonly kind: 'none' }
  | { readonly kind: 'incomplete' }
  | {
      readonly kind: 'placed'
      readonly target: XiTarget
      readonly picks: readonly XiPick[]
      /** The chart before and after, keyed by position id (`slot:<code>` on a new formation). */
      readonly before: Chart
      readonly after: Chart
      /** What placement will do, one line per pick, in ADR 0007's wording. */
      readonly lines: readonly string[]
      /** Placement writes something: an unchanged squad can still be placed. */
      readonly changes: boolean
    }

/** The key that stands for the player an added row creates, until the batch gives them an id. */
export const newPlayerKey = (index: number): string => `row:${index}`

/** The player key a row places: the matched player, or the one this import adds. */
const keyOf = (row: ProposedRow): string =>
  row.group === 'update' ? row.player_id : newPlayerKey(row.index)

/** The row's Starting XI slot isn't one of its positions: noted, never rejected (§7). */
export function outOfPosition(row: ProposedRow): boolean {
  const slot = row.row?.selected_slot
  return slot !== undefined && !row.row!.positions.includes(slot)
}

const sameSet = (a: readonly string[], b: ReadonlySet<string>) =>
  a.length === b.size && a.every((code) => b.has(code))

/** The formation with exactly `slots`, the active one first, then tab order (§7.2). */
function formationWithSlots(
  save: SaveBundle,
  club: Club,
  slots: ReadonlySet<string>,
): Formation | undefined {
  const tabs = formationsOf(save, club.id)
  const ordered = [
    ...tabs.filter((f) => f.id === club.active_formation_id),
    ...tabs.filter((f) => f.id !== club.active_formation_id),
  ]
  return ordered.find((f) =>
    sameSet(
      positionsOf(save, f.id).map((p) => p.slot_code),
      slots,
    ),
  )
}

/** Where the starting eleven go, and what placing them does. */
export function startingXiOf(
  proposal: Proposal,
  save: SaveBundle,
  club: Club,
  choices: XiChoices = XI_DEFAULTS,
): StartingXi {
  const marked = proposal.rows.filter(
    (r) => r.included && r.group !== 'rejected' && r.row?.selected_slot !== undefined,
  )
  if (marked.length === 0) {
    return { kind: 'none' }
  }
  const slots = new Set(marked.map((r) => r.row!.selected_slot!))
  if (marked.length !== FORMATION_SIZE || slots.size !== FORMATION_SIZE || !slots.has('GK')) {
    return { kind: 'incomplete' }
  }
  const reading = inReadingOrder(slots as Set<SlotCode>)
  const existing = formationWithSlots(save, club, slots)
  let target: XiTarget
  let before: Chart
  let positionOf: (slot: string) => string
  if (existing !== undefined) {
    const positions = positionsOf(save, existing.id)
    target = {
      kind: 'existing',
      formation: existing,
      active: existing.id === club.active_formation_id,
    }
    before = chartOf(save, existing.id)
    positionOf = (slot) => positions.find((p) => p.slot_code === slot)!.id
  } else {
    const defaultName = formationName(reading)
    const offerActive = club.active_formation_id !== null
    target = {
      kind: 'new',
      slots: reading,
      defaultName,
      name: choices.name?.trim() || defaultName,
      active: !offerActive || choices.makeActive,
      offerActive,
    }
    positionOf = (slot) => `slot:${slot}`
    before = {
      positions: positionsFor('', reading).map((p) => ({
        id: positionOf(p.slot_code),
        depth: p.depth,
      })),
      slots: [],
    }
  }

  const picks = marked
    .map((r): XiPick => ({
      index: r.index,
      name: r.name,
      slot: r.row!.selected_slot! as SlotCode,
      player: keyOf(r),
    }))
    .sort((a, b) => reading.indexOf(a.slot) - reading.indexOf(b.slot))
  const names = new Map<string, string>([
    ...save.players.map((p): [string, string] => [p.id, p.name]),
    ...picks.map((p): [string, string] => [p.player, p.name]),
  ])

  let chart = before
  const lines = picks.map((pick) => {
    const positionId = positionOf(pick.slot)
    const placed = placeAt(chart, positionId, pick.player, 1, { onFull: 'grow' })
    chart = placed.chart
    return lineFor(pick, placed, names, chart, positionId)
  })
  const changes = target.kind === 'new' || chartChanged(before, chart)
  return { kind: 'placed', target, picks, before, after: chart, lines, changes }
}

/** `Saliba → DCR #1; Gabriel and below move down one` (ADR 0007's wording). */
function lineFor(
  pick: XiPick,
  placed: ReturnType<typeof placeAt>,
  names: ReadonlyMap<string, string>,
  after: Chart,
  positionId: string,
): string {
  const [self, ...others] = placed.moved
  if (self === undefined) {
    return `${pick.name} stays ${pick.slot} #1`
  }
  const reordered = placed.reordered
    ? `${pick.name} was already in ${pick.slot}, so this reorders them: `
    : ''
  const down = [...others].sort((a, b) => a.from! - b.from!)
  const who = down.length === 0 ? '' : names.get(down[0]!.player_id)!
  const shifted =
    down.length === 0
      ? ''
      : down.length === 1
        ? `; ${who} moves down one`
        : `; ${who} and below move down one`
  const depth = after.positions.find((p) => p.id === positionId)!.depth
  const grew = placed.grew ? `; ${pick.slot} grows to ${depth} slots` : ''
  return `${reordered}${pick.name} → ${pick.slot} #1${shifted}${grew}`
}

const slotKey = (s: ChartSlot) => `${s.formation_position_id}:${s.player_id}:${s.rank}`

function chartChanged(before: Chart, after: Chart): boolean {
  const was = new Set(before.slots.map(slotKey))
  return (
    after.slots.length !== before.slots.length ||
    after.slots.some((s) => !was.has(slotKey(s))) ||
    after.positions.some((p, i) => p.depth !== before.positions[i]!.depth)
  )
}

/** The result notice's sentence on where the eleven went, or `null` when nothing was placed. */
export function xiNotice(xi: StartingXi): string | null {
  if (xi.kind !== 'placed') {
    return null
  }
  const target = xi.target
  if (target.kind === 'existing') {
    return xi.changes
      ? `Starting XI placed at rank 1 in ${target.formation.name}.`
      : `Starting XI already at rank 1 in ${target.formation.name}.`
  }
  const active = target.active ? ', now active' : ''
  return `Starting XI placed at rank 1 in a new formation, ${target.name}${active}.`
}

/**
 * The placement's writes, for the import's one batch: a new formation, its
 * positions and the club's pointer when it becomes active; then each
 * position's grown `depth`, the shifted ranks and the new slots. Updates carry
 * the stored row's base `version`. `players` maps `row:<index>` to the id the
 * batch gave that new player.
 */
export function xiWrites(
  xi: StartingXi,
  save: SaveBundle,
  club: Club,
  players: ReadonlyMap<string, string>,
  mint: () => string = () => crypto.randomUUID(),
): BatchWrite[] {
  if (xi.kind !== 'placed') {
    return []
  }
  const writes: unknown[] = []
  const positionIds = new Map<string, string>()
  const t = xi.target
  if (t.kind === 'new') {
    const id = mint()
    const last = formationsOf(save, club.id).at(-1)
    writes.push({
      op: 'create',
      entity: 'formation',
      row: {
        id,
        club_id: club.id,
        name: t.name,
        sort_order: last === undefined ? 0 : last.sort_order + 1,
      },
    })
    for (const row of positionsFor(id, t.slots, mint)) {
      positionIds.set(`slot:${row.slot_code}`, row.id)
      writes.push({
        op: 'create',
        entity: 'formation_position',
        row: { ...row, depth: depthOf(xi.after, `slot:${row.slot_code}`) },
      })
    }
    if (t.active) {
      writes.push({ op: 'update', entity: 'club', row: { ...club, active_formation_id: id } })
    }
  } else {
    for (const p of xi.before.positions) {
      const depth = depthOf(xi.after, p.id)
      if (depth !== p.depth) {
        const stored = save.formation_positions.find((fp) => fp.id === p.id)!
        writes.push({ op: 'update', entity: 'formation_position', row: { ...stored, depth } })
      }
    }
  }
  const positionId = (key: string) => positionIds.get(key) ?? key
  const playerId = (key: string) => players.get(key) ?? key
  for (const p of xi.after.positions) {
    const was = new Map(inPosition(xi.before, p.id).map((s) => [s.player_id, s]))
    for (const slot of inPosition(xi.after, p.id)) {
      const old = was.get(slot.player_id)
      if (old === undefined) {
        writes.push({
          op: 'create',
          entity: 'depth_slot',
          row: {
            id: mint(),
            formation_position_id: positionId(p.id),
            player_id: playerId(slot.player_id),
            rank: slot.rank,
          },
        })
      } else if (old.rank !== slot.rank) {
        const stored = save.depth_slots.find((s) => s.id === old.id)!
        writes.push({ op: 'update', entity: 'depth_slot', row: { ...stored, rank: slot.rank } })
      }
    }
  }
  return writes as BatchWrite[]
}

const depthOf = (chart: Chart, positionId: string) =>
  chart.positions.find((p) => p.id === positionId)!.depth
