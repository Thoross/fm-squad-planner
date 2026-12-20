// What a drag on the depth chart picks up and where it can land (ADR 0007
// §2, as amended by FA 17), and what a drop does (§3). Sources are filled
// slots and targets are slots: the squad list sits on its own tab, never on
// screen with the pitch. A drop is the keyboard path's own operation, so it
// writes and reads out the same: a drop on a slot is `place` (through
// `placeAt`).
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { place, type ChartAction } from './operations.ts'

export type DragSource = {
  readonly kind: 'slot'
  readonly positionId: string
  readonly playerId: string
}

export type DropTarget = {
  readonly kind: 'slot'
  readonly positionId: string
  readonly rank: number
}

/** A source's `data-drag` value. Ids are UUIDs, so `:` never appears in one. */
export const dragKey = (source: DragSource): string =>
  `slot:${source.positionId}:${source.playerId}`

/** A target's `data-drop` value. */
export const dropKey = (target: DropTarget): string => `slot:${target.positionId}:${target.rank}`

/** The source a `data-drag` value names, or `null` for anything else. */
export function parseDrag(key: string | undefined): DragSource | null {
  const [kind, a, b] = (key ?? '').split(':')
  return kind === 'slot' && b !== undefined ? { kind, positionId: a, playerId: b } : null
}

/** The target a `data-drop` value names, or `null` for anything else. */
export function parseDrop(key: string | undefined): DropTarget | null {
  const [kind, positionId, rank] = (key ?? '').split(':')
  if (kind === 'slot' && /^\d+$/.test(rank)) {
    return { kind, positionId, rank: Number(rank) }
  }
  return null
}

/** What dropping `source` on `target` does. */
export const dropAction = (
  save: SaveBundle,
  formationId: string,
  source: DragSource,
  target: DropTarget,
): ChartAction => place(save, formationId, target.positionId, source.playerId, target.rank)
