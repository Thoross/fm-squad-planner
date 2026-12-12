import type { DepthSlot, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { bare } from '#lib/formations/edits.ts'
import type { Edit } from '#lib/save/write-queue.ts'
import type { Chart } from './place.ts'

const slotKey = (s: { formation_position_id: string; player_id: string }) =>
  `${s.formation_position_id}:${s.player_id}`

/**
 * The edits that turn `before` into `after`: slots taken out are deleted,
 * those whose rank changed are updated, new ones created, and positions whose
 * depth or role changed are updated. Deletes go first, so no two rows ever
 * claim one rank.
 */
export function editsBetween(
  save: SaveBundle,
  before: Chart,
  after: Chart,
  mint: () => string,
  roles: ReadonlyMap<string, string> = new Map(),
): Edit[] {
  const kept = new Set(after.slots.map(slotKey))
  const was = new Map(before.slots.map((s) => [slotKey(s), s]))
  const deletes = before.slots
    .filter((s) => !kept.has(slotKey(s)))
    .map((s): Edit => ({ op: 'delete', entity: 'depth_slot', id: s.id! }))
  const writes = after.slots.flatMap((s): Edit[] => {
    const old = was.get(slotKey(s))
    if (old === undefined) {
      const row = {
        id: mint(),
        formation_position_id: s.formation_position_id,
        player_id: s.player_id,
        rank: s.rank,
      }
      return [{ op: 'create', entity: 'depth_slot', row }]
    }
    if (old.rank === s.rank) {
      return []
    }
    return [
      { op: 'update', entity: 'depth_slot', row: { ...bare(old as DepthSlot), rank: s.rank } },
    ]
  })
  const byId = new Map(save.formation_positions.map((position) => [position.id, position]))
  const positions = after.positions.flatMap(({ id, depth }): Edit[] => {
    const fp = byId.get(id)!
    const role = roles.get(id)
    if (depth === fp.depth && role === undefined) {
      return []
    }
    const row = { ...bare(fp), depth, ...(role === undefined ? {} : { in_possession_role: role }) }
    return [{ op: 'update', entity: 'formation_position', row }]
  })
  return [...deletes, ...positions, ...writes]
}
