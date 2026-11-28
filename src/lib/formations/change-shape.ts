// Change shape (ADR 0019 §8): a formation's eleven swapped for another eleven
// without rebuilding its chart. Kept codes keep their position rows; players on
// removed codes are carried, one code to one code, to added ones, or to Nobody.
// Pure, so the grid dialog and its Move players step only render these.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
import { positionGroupOf, type SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { PITCH } from '@thoross/fm-squad-planner-design-system/values'
import type { Edit } from '#lib/save/write-queue.ts'
import { bare, positionsOf } from './edits.ts'
import { inReadingOrder, positionsFor, shapeProblem } from './shape.ts'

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

/** Where each removed code's players go: an added code, or `null` for Nobody. */
export type Pairings = ReadonlyMap<SlotCode, SlotCode | null>

function cellOf(code: SlotCode): readonly [row: number, col: number] {
  const row = PITCH.findIndex((cells) => cells.includes(code))
  return [row, PITCH[row].indexOf(code)]
}

/** -1 left of centre, 0 the centre column, 1 right. */
const sideOf = (code: SlotCode) => Math.sign(cellOf(code)[1] - 2)

/**
 * How well `to` takes `from`'s players, smallest best: same position group
 * first, then the nearest grid cell, then the same side.
 */
function fit(from: SlotCode, to: SlotCode): readonly number[] {
  const [r1, c1] = cellOf(from)
  const [r2, c2] = cellOf(to)
  return [
    positionGroupOf(from) === positionGroupOf(to) ? 0 : 1,
    (r1 - r2) ** 2 + (c1 - c2) ** 2,
    sideOf(from) === sideOf(to) ? 0 : 1,
  ]
}

const byFit = (a: readonly number[], b: readonly number[]) =>
  a.reduce((order, value, i) => order || value - b[i], 0)

/**
 * The pre-filled pairings: each of `removed` with the added code that fits it
 * best, best fits first, and each added code taken once. Both lists come in
 * reading order, which breaks any tie.
 */
export function suggestPairings(
  removed: readonly SlotCode[],
  added: readonly SlotCode[],
): Map<SlotCode, SlotCode | null> {
  const candidates = removed
    .flatMap((from) => added.map((to) => ({ from, to, fit: fit(from, to) })))
    .sort((a, b) => byFit(a.fit, b.fit))
  const paired = new Map<SlotCode, SlotCode | null>()
  const taken = new Set<SlotCode>()
  for (const { from, to } of candidates) {
    if (!paired.has(from) && !taken.has(to)) {
      paired.set(from, to)
      taken.add(to)
    }
  }
  return new Map(removed.map((code) => [code, paired.get(code) ?? null]))
}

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
  const { removed } = shapeChange(slotsOf(save, formationId), next)
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  return removed.flatMap((code): Displaced[] => {
    const position = positionsOf(save, formationId).find((p) => p.slot_code === code)!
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
  const positions = positionsOf(save, formationId)
  const at = (code: SlotCode) => positions.find((p) => p.slot_code === code)!
  const { removed, added } = shapeChange(slotsOf(save, formationId), next)
  const from = new Map(
    removed.flatMap((code) => {
      const to = pairings.get(code)
      return to == null ? [] : [[to, at(code)] as const]
    }),
  )
  const order = new Map(inReadingOrder(next).map((code, index) => [code, index]))

  const deletes = removed.map((code): Edit => ({
    op: 'delete',
    entity: 'formation_position',
    id: at(code).id,
  }))
  const renumbered = positions.flatMap((p): Edit[] => {
    const sort_order = order.get(p.slot_code as SlotCode)
    return sort_order === undefined || sort_order === p.sort_order
      ? []
      : [{ op: 'update', entity: 'formation_position', row: { ...bare(p), sort_order } }]
  })
  const created = positionsFor(formationId, added, mint).map((row) => {
    const source = from.get(row.slot_code as SlotCode)
    const sameGroup = source?.position_group === row.position_group
    return {
      ...row,
      sort_order: order.get(row.slot_code as SlotCode)!,
      depth: source?.depth ?? row.depth,
      in_possession_role: sameGroup ? source.in_possession_role : null,
      out_of_possession_role: sameGroup ? source.out_of_possession_role : null,
    }
  })
  const carried = created.flatMap((row) => {
    const source = from.get(row.slot_code as SlotCode)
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
  const edits: Edit[] = [
    ...deletes,
    ...renumbered,
    ...created.map((row): Edit => ({ op: 'create', entity: 'formation_position', row })),
    ...carried,
  ]
  return { edits, summary: summarise(save, formationId, removed, pairings, edits) }
}

/** What the change to `next` with `pairings` says about players moved to Nobody. */
export const nobodySummary = (
  save: SaveBundle,
  formationId: string,
  next: readonly SlotCode[],
  pairings: Pairings,
): string => changeShape(save, formationId, next, pairings, () => '').summary

/** Who went to Nobody: off the chart, or still on it at another position. */
function summarise(
  save: SaveBundle,
  formationId: string,
  removed: readonly SlotCode[],
  pairings: Pairings,
  edits: readonly Edit[],
): string {
  const positions = positionsOf(save, formationId)
  const gone = new Set(edits.flatMap((e) => (e.op === 'delete' ? [e.id] : [])))
  const stillOn = new Set([
    ...save.depth_slots
      .filter((s) => !gone.has(s.formation_position_id))
      .filter((s) => positions.some((p) => p.id === s.formation_position_id))
      .map((s) => s.player_id),
    ...edits.flatMap((e) =>
      e.op === 'create' && e.entity === 'depth_slot' ? [e.row.player_id] : [],
    ),
  ])
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  const leaving: string[] = []
  const elsewhere: { name: string; code: SlotCode }[] = []
  for (const code of removed.filter((c) => pairings.get(c) == null)) {
    const position = positions.find((p) => p.slot_code === code)!
    for (const { player_id } of depthSlotsAt(save, position.id)) {
      const name = names.get(player_id)!
      if (stillOn.has(player_id)) {
        elsewhere.push({ name, code })
      } else if (!leaving.includes(name)) {
        leaving.push(name)
      }
    }
  }
  const sentences = []
  if (leaving.length > 0) {
    const one = leaving.length === 1
    sentences.push(
      `${listFormat.format(leaving)} ${one ? 'goes' : 'go'} to Not in this formation, and ${one ? 'stays' : 'stay'} in the squad.`,
    )
  }
  for (const { name, code } of elsewhere) {
    sentences.push(`${name} comes off ${code} and stays on the chart elsewhere.`)
  }
  return sentences.join(' ')
}
