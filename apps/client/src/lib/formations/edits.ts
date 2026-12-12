// A club's formations as tabs (ADR 0019 §§7, 9): each user action as the edits
// it makes, for the active save to apply. Plain `.ts`, so the depth chart only
// renders these.
import type {
  Club,
  Formation,
  FormationPosition,
  SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import type { Edit } from '#lib/save/write-queue.ts'
import { positionsFor } from './shape.ts'

/**
 * A row as an update writes it. An update goes on the version the queue
 * holds, not the row's own, so the version is dropped.
 */
export function bare<T extends { version?: number }>(row: T): Omit<T, 'version'> {
  const copy = { ...row }
  delete copy.version
  return copy
}

/** The club's formations in tab order. */
export const formationsOf = (save: SaveBundle, clubId: string): Formation[] =>
  save.formations.filter((f) => f.club_id === clubId).sort((a, b) => a.sort_order - b.sort_order)

/** Make `formationId` the club's active formation: what switching tab does. */
export const switchFormation = (club: Club, formationId: string | null): Edit[] => [
  { op: 'update', entity: 'club', row: { ...bare(club), active_formation_id: formationId } },
]

/**
 * A new formation from a slot set, as one batch: the formation as the last
 * tab, its positions, and the club pointing at it (§7).
 */
export function addFormation(
  save: SaveBundle,
  club: Club,
  name: string,
  slots: readonly SlotCode[],
  mint: () => string = () => crypto.randomUUID(),
): Edit[] {
  const id = mint()
  const last = formationsOf(save, club.id).at(-1)
  const formation = {
    id,
    club_id: club.id,
    name: name.trim(),
    sort_order: last === undefined ? 0 : last.sort_order + 1,
  }
  return [
    { op: 'create', entity: 'formation', row: formation },
    ...positionsFor(id, slots, mint).map((row): Edit => ({
      op: 'create',
      entity: 'formation_position',
      row,
    })),
    ...switchFormation(club, id),
  ]
}

export const renameFormation = (formation: Formation, name: string): Edit[] => [
  { op: 'update', entity: 'formation', row: { ...bare(formation), name: name.trim() } },
]

/**
 * Move a tab one place left (`-1`) or right (`1`). The tabs are renumbered
 * 0..n-1 in their new order, and only those whose number changes are written.
 */
export function moveFormation(save: SaveBundle, formationId: string, by: -1 | 1): Edit[] {
  const tabs = formationsOf(save, save.formations.find((f) => f.id === formationId)!.club_id)
  const from = tabs.findIndex((f) => f.id === formationId)
  const to = from + by
  if (to < 0 || to >= tabs.length) {
    return []
  }
  ;[tabs[from], tabs[to]] = [tabs[to], tabs[from]]
  return tabs.flatMap((formation, index): Edit[] =>
    formation.sort_order === index
      ? []
      : [{ op: 'update', entity: 'formation', row: { ...bare(formation), sort_order: index } }],
  )
}

/**
 * Delete a formation, its positions and their depth slots go with it (the
 * DDL's cascade). If it was active, the first remaining tab becomes active in
 * the same batch, written before the delete so the cascade has nothing to null.
 */
export function deleteFormation(save: SaveBundle, formationId: string): Edit[] {
  const formation = save.formations.find((f) => f.id === formationId)!
  const club = save.clubs.find((c) => c.id === formation.club_id)!
  const next = formationsOf(save, club.id).find((f) => f.id !== formationId) ?? null
  return [
    ...(club.active_formation_id === formationId ? switchFormation(club, next?.id ?? null) : []),
    { op: 'delete', entity: 'formation', id: formationId },
  ]
}

/** A formation's positions in the order the chart shows them. */
export const positionsOf = (save: SaveBundle, formationId: string): FormationPosition[] =>
  save.formation_positions
    .filter((p) => p.formation_id === formationId)
    .sort((a, b) => a.sort_order - b.sort_order)

/** The names of the players on a formation's chart, each once, in chart order. */
export function playersOnChart(save: SaveBundle, formationId: string): string[] {
  const positions = new Map(positionsOf(save, formationId).map((p) => [p.id, p]))
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  const ordered = save.depth_slots
    .filter((slot) => positions.has(slot.formation_position_id))
    .sort(
      (a, b) =>
        positions.get(a.formation_position_id)!.sort_order -
          positions.get(b.formation_position_id)!.sort_order || a.rank - b.rank,
    )
  return [...new Set(ordered.map((slot) => names.get(slot.player_id)!))]
}

const listFormat = new Intl.ListFormat('en-GB')

/** What the delete confirm says happens to the players on a formation's chart (§9). */
export function whoLeavesTheChart(save: SaveBundle, formationId: string): string {
  const names = playersOnChart(save, formationId)
  if (names.length === 0) {
    return 'Nobody is on its chart.'
  }
  const one = names.length === 1
  return `${listFormat.format(names)} ${one ? 'leaves' : 'leave'} the chart, and ${one ? 'stays' : 'stay'} in the squad.`
}
