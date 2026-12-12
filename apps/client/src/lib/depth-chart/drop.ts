// What a drag on the depth chart picks up and where it can land (ADR 0007
// §2), and what a drop does (§3). Sources are filled slots and squad rows;
// targets are slots and the squad list. A drop is the keyboard path's own
// operation, so it writes and reads out the same: a drop on a slot is
// `place` (through `placeAt`), and a drop on the squad list takes the player
// out of the slot they were dragged from.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { place, takeOutOfSlot, type ChartAction } from './operations.ts'

export type DragSource =
  | { readonly kind: 'slot'; readonly positionId: string; readonly playerId: string }
  | { readonly kind: 'player'; readonly playerId: string }

export type DropTarget =
  | { readonly kind: 'slot'; readonly positionId: string; readonly rank: number }
  | { readonly kind: 'squad' }

/** A source's `data-drag` value. Ids are UUIDs, so `:` never appears in one. */
export const dragKey = (source: DragSource): string =>
  source.kind === 'slot'
    ? `slot:${source.positionId}:${source.playerId}`
    : `player:${source.playerId}`

/** A target's `data-drop` value. */
export const dropKey = (target: DropTarget): string =>
  target.kind === 'slot' ? `slot:${target.positionId}:${target.rank}` : 'squad'

/** The source a `data-drag` value names, or `null` for anything else. */
export function parseDrag(key: string | undefined): DragSource | null {
  const [kind, a, b] = (key ?? '').split(':')
  if (kind === 'slot' && b !== undefined) {
    return { kind, positionId: a, playerId: b }
  }
  if (kind === 'player' && a !== undefined) {
    return { kind, playerId: a }
  }
  return null
}

/** The target a `data-drop` value names, or `null` for anything else. */
export function parseDrop(key: string | undefined): DropTarget | null {
  const [kind, positionId, rank] = (key ?? '').split(':')
  if (kind === 'squad') {
    return { kind }
  }
  if (kind === 'slot' && /^\d+$/.test(rank)) {
    return { kind, positionId, rank: Number(rank) }
  }
  return null
}

/** What dropping `source` on `target` does, or `null` when it does nothing. */
export function dropAction(
  save: SaveBundle,
  formationId: string,
  source: DragSource,
  target: DropTarget,
): ChartAction | null {
  if (target.kind === 'slot') {
    return place(save, formationId, target.positionId, source.playerId, target.rank)
  }
  return source.kind === 'slot'
    ? takeOutOfSlot(save, formationId, source.positionId, source.playerId)
    : null
}
