// The starting eleven (ADR 0014 §7, ADR 0019 §§3–4): the players FM picked,
// placed at rank 1 of their slots in a formation with exactly their slot set,
// or in a new one the review proposes. A pure function of the proposal, the
// save and the review's two formation choices, like the proposal itself, so a
// reload recomputes it. Placement uses the depth chart's `placeAt`, with a
// full position growing instead of pushing anyone off: an import only adds.
import {
  FORMATION_SIZE,
  type Club,
  type Formation,
  type SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { chartOf } from '#lib/depth-chart/operations.ts'
import { placeAt, type Chart, type Placement } from '#lib/depth-chart/place.ts'
import { formationsOf, positionsOf } from '#lib/formations/edits.ts'
import { formationName, inReadingOrder, positionsFor } from '#lib/formations/shape.ts'
import type { Proposal, ProposedRow } from './propose.ts'
import { previewPositionId } from './starting-xi-writes.ts'

export { xiWrites } from './starting-xi-writes.ts'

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

/** The row's Starting XI slot isn't one of its positions: noted, never rejected (§7). */
export function outOfPosition(row: ProposedRow): boolean {
  const player = row.row
  return player?.selected_slot !== undefined && !player.positions.includes(player.selected_slot)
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

function pickOf(row: ProposedRow): XiPick[] {
  const slot = row.row?.selected_slot
  if (!row.included || row.group === 'rejected' || slot === undefined) {
    return []
  }
  return [
    {
      index: row.index,
      name: row.name,
      slot,
      player: row.group === 'update' ? row.player_id : newPlayerKey(row.index),
    },
  ]
}

function placementTarget(
  save: SaveBundle,
  club: Club,
  slots: ReadonlySet<SlotCode>,
  reading: readonly SlotCode[],
  choices: XiChoices,
): { target: XiTarget; before: Chart; positionId: (slot: SlotCode) => string } {
  const existing = formationWithSlots(save, club, slots)
  if (existing !== undefined) {
    const positions = positionsOf(save, existing.id)
    return {
      target: {
        kind: 'existing',
        formation: existing,
        active: existing.id === club.active_formation_id,
      },
      before: chartOf(save, existing.id),
      positionId: (slot) => positions.find((position) => position.slot_code === slot)!.id,
    }
  }

  const defaultName = formationName(reading)
  const offerActive = club.active_formation_id !== null
  return {
    target: {
      kind: 'new',
      slots: reading,
      defaultName,
      name: choices.name?.trim() || defaultName,
      active: !offerActive || choices.makeActive,
      offerActive,
    },
    before: {
      positions: positionsFor('', reading, () => '').map(({ slot_code, depth }) => ({
        id: previewPositionId(slot_code),
        depth,
      })),
      slots: [],
    },
    positionId: previewPositionId,
  }
}

/** Where the starting eleven go, and what placing them does. */
export function startingXiOf(
  proposal: Proposal,
  save: SaveBundle,
  club: Club,
  choices: XiChoices = XI_DEFAULTS,
): StartingXi {
  const picks = proposal.rows.flatMap(pickOf)
  if (picks.length === 0) {
    return { kind: 'none' }
  }
  const slots = new Set(picks.map((pick) => pick.slot))
  if (picks.length !== FORMATION_SIZE || slots.size !== FORMATION_SIZE || !slots.has('GK')) {
    return { kind: 'incomplete' }
  }

  const reading = inReadingOrder(slots)
  const { target, before, positionId } = placementTarget(save, club, slots, reading, choices)
  picks.sort((left, right) => reading.indexOf(left.slot) - reading.indexOf(right.slot))
  const names = new Map(save.players.map(({ id, name }) => [id, name]))
  for (const pick of picks) {
    names.set(pick.player, pick.name)
  }

  let after = before
  let changes = target.kind === 'new'
  const lines: string[] = []
  for (const pick of picks) {
    const id = positionId(pick.slot)
    const placed = placeAt(after, id, pick.player, 1, { onFull: 'grow' })
    after = placed.chart
    changes ||= placed.moved.length > 0
    lines.push(lineFor(pick, placed, names, id))
  }
  return { kind: 'placed', target, picks, before, after, lines, changes }
}

/** `Saliba → DCR #1; Gabriel and below move down one` (ADR 0007's wording). */
function lineFor(
  pick: XiPick,
  placed: Placement,
  names: ReadonlyMap<string, string>,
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
  const depth = placed.chart.positions.find((p) => p.id === positionId)!.depth
  const grew = placed.grew ? `; ${pick.slot} grows to ${depth} slots` : ''
  return `${reordered}${pick.name} → ${pick.slot} #1${shifted}${grew}`
}

/** The Starting XI bar's one line, shown with its details folded away (Figma 93-2, 53-2). */
export function xiSummary(xi: StartingXi): string {
  if (xi.kind === 'none') {
    return 'Starting XI: nobody in this file is marked for it'
  }
  if (xi.kind === 'incomplete') {
    return XI_INCOMPLETE
  }
  const target = xi.target
  if (target.kind === 'new') {
    return `Starting XI: no formation has these eleven slots, so the import adds ${target.name}`
  }
  const active = target.active ? ', your active formation' : ''
  return `Starting XI: ${xi.picks.length} players go into ${target.formation.name}${active}`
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
 * Under the placements (Figma 53-2): the `arriving` rows that aren't in the
 * eleven, and what happens to who is already in the formation. `null` when
 * nothing is placed or everyone arriving is in the eleven.
 */
export function xiUnplacedText(xi: StartingXi, arriving: number): string | null {
  const others = xi.kind === 'placed' ? arriving - xi.picks.length : 0
  if (others <= 0) {
    return null
  }
  const verb = others === 1 ? 'arrives' : 'arrive'
  return `The other ${others} ${verb} unplaced. Nobody already in the formation is removed; they move down their slot’s depth.`
}
