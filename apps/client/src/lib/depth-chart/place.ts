// The depth chart's rank rules (ADR 0007 §3), as pure functions over a chart,
// so the chart, its drag and the import (ADR 0014 §7) share one copy:
//
// - ranks have no gaps: a position's filled ranks run 1..n;
// - placing on a filled slot inserts, and a full position drops its last
//   player off the bottom (`fall_off`) or grows a rank (`grow`, import only);
// - taking a player out closes the gap;
// - placing a player into a position they already hold reorders them;
// - nothing here removes a player from the squad. A chart only holds slots.
import { formationPositionSchema } from '@thoross/fm-squad-planner-shared'

/** A filled depth slot. `id` is absent on a slot this chart has just made. */
export interface ChartSlot {
  readonly id?: string
  readonly formation_position_id: string
  readonly player_id: string
  readonly rank: number
}

/** A formation position as the rank rules see it: how many slots it has. */
export interface ChartPosition {
  readonly id: string
  readonly depth: number
}

export interface Chart {
  readonly positions: readonly ChartPosition[]
  readonly slots: readonly ChartSlot[]
}

/** A player whose rank changed: `null` means not in the position. */
export interface Move {
  readonly player_id: string
  readonly from: number | null
  readonly to: number | null
}

/** A chart after one operation, and who it moved. */
export interface Outcome {
  readonly chart: Chart
  /** Everyone whose rank changed, the acting player first. */
  readonly moved: readonly Move[]
}

export interface Placement extends Outcome {
  /** The rank the player ended on. */
  readonly rank: number
  /** The player already held the position, so this reordered them. */
  readonly reordered: boolean
  /** Who fell off the bottom of the position, still in the squad. */
  readonly fellOff: string | null
  /** The position's depth went up by one to make room. */
  readonly grew: boolean
}

export type OnFull = 'fall_off' | 'grow'

/** A position's filled slots, rank 1 first. */
export const inPosition = (chart: Chart, positionId: string): ChartSlot[] =>
  chart.slots
    .filter((slot) => slot.formation_position_id === positionId)
    .sort((a, b) => a.rank - b.rank)

function positionOf(chart: Chart, positionId: string): ChartPosition {
  const position = chart.positions.find((p) => p.id === positionId)
  if (position === undefined) {
    throw new Error(`The chart has no position ${positionId}.`)
  }
  return position
}

/**
 * `chart` with one position's players set to `order` (rank 1 first) and its
 * depth to `depth`, and who changed rank, `first` leading.
 */
function rewrite(
  chart: Chart,
  positionId: string,
  order: readonly ChartSlot[],
  depth: number,
  first?: string,
): Outcome {
  const before = new Map(inPosition(chart, positionId).map((s) => [s.player_id, s.rank]))
  const slots = order.map((slot, index) => ({ ...slot, rank: index + 1 }))
  const after = new Map(slots.map((s) => [s.player_id, s.rank]))
  const moved: Move[] = []
  for (const playerId of new Set([...after.keys(), ...before.keys()])) {
    const from = before.get(playerId) ?? null
    const to = after.get(playerId) ?? null
    if (from !== to) {
      moved.push({ player_id: playerId, from, to })
    }
  }
  moved.sort((a, b) => Number(b.player_id === first) - Number(a.player_id === first))
  return {
    chart: {
      positions: chart.positions.map((p) => (p.id === positionId ? { ...p, depth } : p)),
      slots: [...chart.slots.filter((s) => s.formation_position_id !== positionId), ...slots],
    },
    moved,
  }
}

/**
 * Place `playerId` at `rank` in a position (ADR 0014 §7): inserts, closing
 * any gap above, and reorders a player already there. A full position drops
 * its last player (`fall_off`, the chart's) or grows by one (`grow`, the
 * import's).
 */
export function placeAt(
  chart: Chart,
  positionId: string,
  playerId: string,
  rank: number,
  { onFull = 'fall_off' }: { onFull?: OnFull } = {},
): Placement {
  const position = positionOf(chart, positionId)
  const filled = inPosition(chart, positionId)
  const existing = filled.find((s) => s.player_id === playerId)
  const others = filled.filter((s) => s.player_id !== playerId)
  const full = existing === undefined && others.length >= position.depth
  const grew = full && onFull === 'grow'
  const depth = grew ? position.depth + 1 : position.depth
  // A gap above closes, and past the depth there is no slot to take.
  const at = Math.max(1, Math.min(rank, others.length + 1, depth))
  const order = [...others]
  order.splice(
    at - 1,
    0,
    existing ?? { formation_position_id: positionId, player_id: playerId, rank: at },
  )
  const fell = order.length > depth ? order.pop()! : null
  return {
    ...rewrite(chart, positionId, order, depth, playerId),
    rank: at,
    reordered: existing !== undefined,
    fellOff: fell?.player_id ?? null,
    grew,
  }
}

/** Take `playerId` out of a position; everyone below moves up one. */
export function takeOut(chart: Chart, positionId: string, playerId: string): Outcome {
  const filled = inPosition(chart, positionId)
  if (!filled.some((s) => s.player_id === playerId)) {
    return { chart, moved: [] }
  }
  const depth = positionOf(chart, positionId).depth
  return rewrite(
    chart,
    positionId,
    filled.filter((s) => s.player_id !== playerId),
    depth,
    playerId,
  )
}

/** Move `playerId` one rank up (`-1`) or down (`1`) within a position. */
export function nudge(chart: Chart, positionId: string, playerId: string, by: -1 | 1): Outcome {
  const order = inPosition(chart, positionId)
  const from = order.findIndex((s) => s.player_id === playerId)
  const to = from + by
  if (from === -1 || to < 0 || to >= order.length) {
    return { chart, moved: [] }
  }
  ;[order[from], order[to]] = [order[to], order[from]]
  return rewrite(chart, positionId, order, positionOf(chart, positionId).depth, playerId)
}

/** The most slots a position can have: the package's own `depth` bound. */
export const MAX_DEPTH: number = formationPositionSchema.shape.depth.unwrap().maxValue!

/**
 * Configure a position's depth, 1 to `MAX_DEPTH`. Lowering it below the filled
 * ranks drops the players past it off the bottom, still in the squad.
 */
export function setDepth(chart: Chart, positionId: string, depth: number): Outcome {
  const kept = Math.min(MAX_DEPTH, Math.max(1, depth))
  return rewrite(chart, positionId, inPosition(chart, positionId).slice(0, kept), kept)
}
