import type { BatchWrite, Club, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { inPosition, type Chart } from '#lib/depth-chart/place.ts'
import { formationsOf } from '#lib/formations/edits.ts'
import { positionsFor } from '#lib/formations/shape.ts'
import type { StartingXi, XiTarget } from './starting-xi.ts'

/** A new formation's preview has slot codes in place of stored position IDs. */
export const previewPositionId = (slot: string): string => `slot:${slot}`

type PlacedXi = Extract<StartingXi, { kind: 'placed' }>

const depthOf = (chart: Chart, positionId: string) =>
  chart.positions.find((position) => position.id === positionId)!.depth

function newFormationWrites(
  after: Chart,
  target: Extract<XiTarget, { kind: 'new' }>,
  save: SaveBundle,
  club: Club,
  mint: () => string,
): { writes: BatchWrite[]; positionIds: ReadonlyMap<string, string> } {
  const id = mint()
  const last = formationsOf(save, club.id).at(-1)
  const positionIds = new Map<string, string>()
  const writes: BatchWrite[] = [
    {
      op: 'create',
      entity: 'formation',
      row: { id, club_id: club.id, name: target.name, sort_order: (last?.sort_order ?? -1) + 1 },
    },
  ]
  for (const row of positionsFor(id, target.slots, mint)) {
    const key = previewPositionId(row.slot_code)
    positionIds.set(key, row.id)
    writes.push({
      op: 'create',
      entity: 'formation_position',
      row: { ...row, depth: depthOf(after, key) },
    })
  }
  if (target.active) {
    writes.push({
      op: 'update',
      entity: 'club',
      row: { ...club, version: club.version!, active_formation_id: id },
    })
  }
  return { writes, positionIds }
}

function grownPositionWrites(xi: PlacedXi, save: SaveBundle): BatchWrite[] {
  return xi.before.positions.flatMap((position): BatchWrite[] => {
    const depth = depthOf(xi.after, position.id)
    if (depth === position.depth) {
      return []
    }
    const stored = save.formation_positions.find((row) => row.id === position.id)!
    return [
      {
        op: 'update',
        entity: 'formation_position',
        row: { ...stored, version: stored.version!, depth },
      },
    ]
  })
}

function depthSlotWrites(
  xi: PlacedXi,
  save: SaveBundle,
  positionIds: ReadonlyMap<string, string>,
  players: ReadonlyMap<string, string>,
  mint: () => string,
): BatchWrite[] {
  const writes: BatchWrite[] = []
  for (const { id } of xi.after.positions) {
    const previous = new Map(inPosition(xi.before, id).map((slot) => [slot.player_id, slot]))
    for (const { player_id, rank } of inPosition(xi.after, id)) {
      const old = previous.get(player_id)
      if (old === undefined) {
        writes.push({
          op: 'create',
          entity: 'depth_slot',
          row: {
            id: mint(),
            formation_position_id: positionIds.get(id) ?? id,
            player_id: players.get(player_id) ?? player_id,
            rank,
          },
        })
      } else if (old.rank !== rank) {
        const stored = save.depth_slots.find((row) => row.id === old.id)!
        writes.push({
          op: 'update',
          entity: 'depth_slot',
          row: { ...stored, version: stored.version!, rank },
        })
      }
    }
  }
  return writes
}

/**
 * The placement's writes, for the import's one batch. Formation and position
 * changes come before slot writes. Updates carry the stored row's base
 * `version`. `players` resolves `row:<index>` to the newly created player's ID.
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
  const { writes, positionIds } =
    xi.target.kind === 'new'
      ? newFormationWrites(xi.after, xi.target, save, club, mint)
      : { writes: grownPositionWrites(xi, save), positionIds: new Map<string, string>() }
  return [...writes, ...depthSlotWrites(xi, save, positionIds, players, mint)]
}
