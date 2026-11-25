// The depth chart's operations on a save (ADR 0007): each user action as the
// edits it makes, one batch, and the one sentence the live region reads out
// (§5). The rank rules themselves are `place.ts`'s; this module only reads the
// chart out of the save, writes the difference back and words it.
import type { DepthSlot, FormationPosition, SaveBundle } from '@thoross/fm-squad-planner-shared'
import { inPossessionRolesOf } from '@thoross/fm-squad-planner-shared/catalogue'
import { bare, positionsOf } from '#lib/formations/edits.ts'
import type { Edit } from '#lib/save/write-queue.ts'
import {
  inPosition,
  nudge,
  placeAt,
  setDepth,
  takeOut,
  type Chart,
  type Move,
  type OnFull,
} from './place.ts'

/** A new row's id. */
const newId = (): string => crypto.randomUUID()

/** One user action on the chart. */
export interface ChartAction {
  readonly edits: Edit[]
  /** The sentence the live region reads out. */
  readonly announcement: string
}

/** A formation's chart as the rank rules see it. */
export function chartOf(save: SaveBundle, formationId: string): Chart {
  const positions = positionsOf(save, formationId)
  const ids = new Set(positions.map((p) => p.id))
  return {
    positions: positions.map((p) => ({ id: p.id, depth: p.depth })),
    slots: save.depth_slots.filter((slot) => ids.has(slot.formation_position_id)),
  }
}

const slotKey = (s: { formation_position_id: string; player_id: string }) =>
  `${s.formation_position_id}:${s.player_id}`

/**
 * The edits that turn `before` into `after`: slots taken out are deleted,
 * those whose rank changed are updated, new ones created, and positions whose
 * depth or role changed are updated. Deletes go first, so no two rows ever
 * claim one rank.
 */
function editsBetween(
  save: SaveBundle,
  before: Chart,
  after: Chart,
  mint: () => string,
  roles: ReadonlyMap<string, string> = new Map(),
): Edit[] {
  const kept = new Map(after.slots.map((s) => [slotKey(s), s]))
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
  const positions = after.positions.flatMap(({ id, depth }): Edit[] => {
    const fp = save.formation_positions.find((p) => p.id === id)!
    const role = roles.get(id)
    if (depth === fp.depth && role === undefined) {
      return []
    }
    const row = { ...bare(fp), depth, ...(role === undefined ? {} : { in_possession_role: role }) }
    return [{ op: 'update', entity: 'formation_position', row }]
  })
  return [...deletes, ...positions, ...writes]
}

const listFormat = new Intl.ListFormat('en-GB')

interface Words {
  readonly name: (playerId: string) => string
  readonly position: FormationPosition
}

function wordsFor(save: SaveBundle, positionId: string): Words {
  const names = new Map(save.players.map((p) => [p.id, p.name]))
  return {
    name: (playerId) => names.get(playerId)!,
    position: save.formation_positions.find((fp) => fp.id === positionId)!,
  }
}

/** `Kai Havertz and below moved down one.`, naming the highest-ranked of `moved`. */
function shifted(words: Words, moved: readonly Move[], direction: 'down' | 'up'): string {
  if (moved.length === 0) {
    return ''
  }
  const top = [...moved].sort((a, b) => a.from! - b.from!)[0]
  const who =
    moved.length === 1 ? words.name(top.player_id) : `${words.name(top.player_id)} and below`
  return ` ${who} moved ${direction} one.`
}

/** `Ethan Nwaneri fell off the bottom of AMC — still in the squad.` */
function fell(words: Words, playerIds: readonly string[]): string {
  if (playerIds.length === 0) {
    return ''
  }
  const who = listFormat.format(playerIds.map(words.name))
  return ` ${who} fell off the bottom of ${words.position.slot_code} — still in the squad.`
}

/** `Bukayo Saka now AMR #2, Ethan Nwaneri #1.`: everyone moved, the actor first. */
function reranked(words: Words, moved: readonly Move[]): string {
  const [first, ...rest] = moved
  const others = rest.map((m) => `, ${words.name(m.player_id)} #${m.to}`).join('')
  return `${words.name(first.player_id)} now ${words.position.slot_code} #${first.to}${others}.`
}

/**
 * The in-possession role a player's best role gives a position: the group's
 * role of that name, matched without case, if the position has none yet.
 */
function prefilledRole(save: SaveBundle, position: FormationPosition, playerId: string) {
  if (position.in_possession_role !== null) {
    return undefined
  }
  const best = save.players.find((p) => p.id === playerId)!.best_role ?? ''
  const name = roleNameOf(best.trim()).toLowerCase()
  return inPossessionRolesOf(position.position_group).find((role) => role.toLowerCase() === name)
}

/**
 * Place a player at a position's rank (ADR 0007 §§1, 3): inserts, falls the
 * last player off a full position, reorders a player already there. Placing a
 * player newly into a position with no in-possession role gives it their best
 * role, when that is one of the group's.
 */
export function place(
  save: SaveBundle,
  formationId: string,
  positionId: string,
  playerId: string,
  rank: number,
  mint: () => string = newId,
  onFull: OnFull = 'fall_off',
): ChartAction {
  const before = chartOf(save, formationId)
  const result = placeAt(before, positionId, playerId, rank, { onFull })
  const words = wordsFor(save, positionId)
  const code = words.position.slot_code
  // The first choice sets the position's role: a backup placed below does not.
  const role =
    result.reordered || result.rank !== 1
      ? undefined
      : prefilledRole(save, words.position, playerId)
  const edits = editsBetween(
    save,
    before,
    result.chart,
    mint,
    new Map(role === undefined ? [] : [[positionId, role]]),
  )
  const name = words.name(playerId)
  if (result.reordered) {
    const announcement =
      result.moved.length === 0
        ? `${name} was already at ${code} #${result.rank}.`
        : `${name} was already in ${code}, so this reorders them. ${reranked(words, result.moved)}`
    return { edits, announcement }
  }
  const [, ...others] = result.moved
  const down = others.filter((m) => m.to !== null)
  return {
    edits,
    announcement:
      `${name} placed at ${code} #${result.rank}.` +
      shifted(words, down, 'down') +
      fell(words, result.fellOff === null ? [] : [result.fellOff]),
  }
}

/**
 * *Add as #N* (ADR 0029 §3): place a player in the first empty rank, or in a
 * new rank when every one is full, so nobody falls off.
 */
export function addAsNext(
  save: SaveBundle,
  formationId: string,
  positionId: string,
  playerId: string,
): ChartAction {
  const rank = inPosition(chartOf(save, formationId), positionId).length + 1
  return place(save, formationId, positionId, playerId, rank, newId, 'grow')
}

/** Where a player still sits in a formation: `DCR #1, ST #2`. */
function seatsIn(save: SaveBundle, chart: Chart, playerId: string): string {
  const codes = new Map(save.formation_positions.map((fp) => [fp.id, fp.slot_code]))
  return chart.positions
    .flatMap((p) => inPosition(chart, p.id))
    .filter((s) => s.player_id === playerId)
    .map((s) => `${codes.get(s.formation_position_id)} #${s.rank}`)
    .join(', ')
}

/**
 * Take a player out of a position (ADR 0007 §§3–4): everyone below moves up
 * one, and the player stays in the squad. Never a delete of the player.
 */
export function takeOutOfSlot(
  save: SaveBundle,
  formationId: string,
  positionId: string,
  playerId: string,
): ChartAction {
  const before = chartOf(save, formationId)
  const result = takeOut(before, positionId, playerId)
  if (result.moved.length === 0) {
    return { edits: [], announcement: '' }
  }
  const words = wordsFor(save, positionId)
  const [out, ...up] = result.moved
  const still = seatsIn(save, result.chart, playerId)
  return {
    edits: editsBetween(save, before, result.chart, newId),
    announcement:
      `${words.name(playerId)} taken out of ${words.position.slot_code} #${out.from}.` +
      shifted(words, up, 'up') +
      (still === '' ? ' Now unassigned — still in the squad.' : ` Still at ${still}.`),
  }
}

/** Move a player one rank up (`-1`) or down (`1`): Alt+← / Alt+→. */
export function reorder(
  save: SaveBundle,
  formationId: string,
  positionId: string,
  playerId: string,
  by: -1 | 1,
): ChartAction {
  const before = chartOf(save, formationId)
  const result = nudge(before, positionId, playerId, by)
  if (result.moved.length === 0) {
    return { edits: [], announcement: '' }
  }
  return {
    edits: editsBetween(save, before, result.chart, newId),
    announcement: reranked(wordsFor(save, positionId), result.moved),
  }
}

/**
 * Configure how many slots a position has. Lowering it past the filled ranks
 * drops those players off the bottom, still in the squad (ADR 0007,
 * Consequences).
 */
export function changeDepth(
  save: SaveBundle,
  formationId: string,
  positionId: string,
  depth: number,
): ChartAction {
  const before = chartOf(save, formationId)
  const result = setDepth(before, positionId, depth)
  const words = wordsFor(save, positionId)
  const kept = result.chart.positions.find((p) => p.id === positionId)!.depth
  return {
    edits: editsBetween(save, before, result.chart, newId),
    announcement:
      `${words.position.slot_code} now has ${kept} ${kept === 1 ? 'slot' : 'slots'}.` +
      fell(
        words,
        result.moved.map((m) => m.player_id),
      ),
  }
}

/** A role's key in the one select: `<group>::<name>` (ADR 0005 §3). */
export const roleKey = (group: string, name: string): string => `${group}::${name}`

/** The role name a key, or a bare name, stands for. */
export function roleNameOf(key: string): string {
  const at = key.indexOf('::')
  return at === -1 ? key : key.slice(at + 2)
}

export type RoleKind = 'in_possession_role' | 'out_of_possession_role'

/**
 * Set a position's role from the one select's key, `<group>::<name>` (ADR
 * 0005 §3), or clear it with `null`. The row stores the name: the group is
 * the position's own.
 */
export function setRole(
  save: SaveBundle,
  positionId: string,
  kind: RoleKind,
  key: string | null,
): Edit[] {
  const position = save.formation_positions.find((fp) => fp.id === positionId)!
  const name = key === null ? null : roleNameOf(key)
  return [{ op: 'update', entity: 'formation_position', row: { ...bare(position), [kind]: name } }]
}
