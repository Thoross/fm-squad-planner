// Change shape (ADR 0019 §8): a formation's eleven swapped for another eleven
// without rebuilding its chart. Kept codes keep their position rows; players on
// removed codes are carried, one code to one code, to added ones, or to Nobody.
// Pure, so the grid dialog and its Move players step only render these.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import type { Edit } from '#lib/save/write-queue.ts'
import { bare, positionsOf } from './edits.ts'
import type { Pairings } from './shape-pairings.ts'
import { inReadingOrder, positionsFor, shapeProblem } from './shape.ts'

export { suggestPairings, type Pairings } from './shape-pairings.ts'

/** What a change does to the codes, each list in the grid's reading order. */
export interface ShapeChange {
  readonly kept: SlotCode[]
  readonly removed: SlotCode[]
  readonly added: SlotCode[]
}

export function shapeChange(current: Iterable<SlotCode>, next: Iterable<SlotCode>): ShapeChange {
  const was = new Set(current)
  const will = new Set(next)
  return {
    kept: inReadingOrder([...was].filter((code) => will.has(code))),
    removed: inReadingOrder([...was].filter((code) => !will.has(code))),
    added: inReadingOrder([...will].filter((code) => !was.has(code))),
  }
}

/** A formation's slot codes in reading order. */
export const slotsOf = (save: SaveBundle, formationId: string): SlotCode[] =>
  inReadingOrder(positionsOf(save, formationId).map((p) => p.slot_code as SlotCode))

/** A removed code that has players, and their names in rank order. */
export interface Displaced {
  readonly code: SlotCode
  readonly names: string[]
}

/** The removed codes that have players: the Move players step's rows. */
export function displacedBy(
  save: SaveBundle,
  formationId: string,
  next: readonly SlotCode[],
): Displaced[] {
  const positions = positionsOf(save, formationId)
  const { removed } = shapeChange(
    positions.map((position) => position.slot_code as SlotCode),
    next,
  )
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  return removed.flatMap((code): Displaced[] => {
    const position = positions.find((p) => p.slot_code === code)!
    const ranked = depthSlotsAt(save, position.id).map((s) => names.get(s.player_id)!)
    return ranked.length === 0 ? [] : [{ code, names: ranked }]
  })
}

const depthSlotsAt = (save: SaveBundle, positionId: string) =>
  save.depth_slots
    .filter((s) => s.formation_position_id === positionId)
    .sort((a, b) => a.rank - b.rank)

/**
 * Why `next` can't replace `current`, or `null`: the shape rules, then that
 * it must differ, since an unchanged set has nothing to change.
 */
export function shapeChangeProblem(
  current: readonly SlotCode[],
  next: readonly SlotCode[],
): string | null {
  return (
    shapeProblem(next) ??
    (shapeChange(current, next).removed.length === 0 ? 'Pick a different shape.' : null)
  )
}

const listFormat = new Intl.ListFormat('en-GB')

/** One change of shape: its batch, and what it says about players moved to Nobody. */
export interface ShapeChangeEdits {
  readonly edits: Edit[]
  /** Who went to Nobody, or `''` when nobody did. */
  readonly summary: string
}

function planShapeChange(
  save: SaveBundle,
  formationId: string,
  next: readonly SlotCode[],
  pairings: Pairings,
) {
  const positions = positionsOf(save, formationId)
  const change = shapeChange(
    positions.map((p) => p.slot_code as SlotCode),
    next,
  )
  const order = new Map(inReadingOrder(next).map((code, index) => [code, index]))
  const kept = positions.filter((position) => order.has(position.slot_code as SlotCode))
  const removed = change.removed.map((code) => ({
    code,
    position: positions.find((p) => p.slot_code === code)!,
    destination: pairings.get(code) ?? null,
  }))
  const sources = new Map(removed.map(({ destination, position }) => [destination, position]))
  const added = new Map(change.added.map((code) => [code, sources.get(code)]))
  return { order, kept, removed, added }
}

/**
 * The change to `next` as one batch (§8): removed positions deleted, whose
 * depth slots go with them by cascade; kept positions renumbered to reading
 * order where theirs moved; added positions created; and the moved players'
 * depth slots created on them, ranks in the same order. A removed code missing
 * from `pairings` goes to Nobody.
 */
export function changeShape(
  save: SaveBundle,
  formationId: string,
  next: readonly SlotCode[],
  pairings: Pairings,
  mint: () => string = () => crypto.randomUUID(),
): ShapeChangeEdits {
  const plan = planShapeChange(save, formationId, next, pairings)
  return {
    edits: shapeEdits(save, formationId, plan, mint),
    summary: summariseMoves(save, plan),
  }
}

function shapeEdits(
  save: SaveBundle,
  formationId: string,
  { order, kept, removed, added }: ReturnType<typeof planShapeChange>,
  mint: () => string,
): Edit[] {
  const deletes = removed.map(({ position }): Edit => ({
    op: 'delete',
    entity: 'formation_position',
    id: position.id,
  }))
  const renumbered = kept.flatMap((position): Edit[] => {
    const sort_order = order.get(position.slot_code as SlotCode)!
    return sort_order === position.sort_order
      ? []
      : [{ op: 'update', entity: 'formation_position', row: { ...bare(position), sort_order } }]
  })
  const created = positionsFor(formationId, added.keys(), mint).map((row) => {
    const code = row.slot_code as SlotCode
    const source = added.get(code)
    const roles = source?.position_group === row.position_group ? source : row
    return {
      ...row,
      sort_order: order.get(code)!,
      depth: source?.depth ?? row.depth,
      in_possession_role: roles.in_possession_role,
      out_of_possession_role: roles.out_of_possession_role,
    }
  })
  const carried = created.flatMap((row) => {
    const source = added.get(row.slot_code as SlotCode)
    return source === undefined
      ? []
      : depthSlotsAt(save, source.id).map((slot, index): Edit => ({
          op: 'create',
          entity: 'depth_slot',
          row: {
            id: mint(),
            formation_position_id: row.id,
            player_id: slot.player_id,
            rank: index + 1,
          },
        }))
  })
  return [
    ...deletes,
    ...renumbered,
    ...created.map((row): Edit => ({ op: 'create', entity: 'formation_position', row })),
    ...carried,
  ]
}

/** What the change to `next` with `pairings` says about players moved to Nobody. */
export const nobodySummary = (
  save: SaveBundle,
  formationId: string,
  next: readonly SlotCode[],
  pairings: Pairings,
): string => summariseMoves(save, planShapeChange(save, formationId, next, pairings))

/** Who went to Nobody: off the chart, or still on it at another position. */
function summariseMoves(
  save: SaveBundle,
  { kept, removed, added }: ReturnType<typeof planShapeChange>,
): string {
  // Slots survive on kept positions and follow their source to added positions.
  const stayingPositions = new Set(kept.map((p) => p.id))
  for (const source of added.values()) {
    if (source !== undefined) {
      stayingPositions.add(source.id)
    }
  }
  const stillOn = new Set(
    save.depth_slots
      .filter((s) => stayingPositions.has(s.formation_position_id))
      .map((s) => s.player_id),
  )
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  const leaving = new Set<string>()
  const elsewhere: { name: string; code: SlotCode }[] = []
  for (const { code, position } of removed.filter((move) => move.destination === null)) {
    for (const { player_id } of depthSlotsAt(save, position.id)) {
      const name = names.get(player_id)!
      if (stillOn.has(player_id)) {
        elsewhere.push({ name, code })
      } else {
        leaving.add(name)
      }
    }
  }
  const sentences = []
  if (leaving.size > 0) {
    const result =
      leaving.size === 1
        ? 'goes to Not in this formation, and stays in the squad.'
        : 'go to Not in this formation, and stay in the squad.'
    sentences.push(`${listFormat.format(leaving)} ${result}`)
  }
  for (const { name, code } of elsewhere) {
    sentences.push(`${name} comes off ${code} and stays on the chart elsewhere.`)
  }
  return sentences.join(' ')
}
