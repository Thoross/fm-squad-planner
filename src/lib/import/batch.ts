// What a commit sends (ADR 0014 §6): one batch for every included row that
// isn't rejected, once no included row is ambiguous. An import only adds: it
// never deletes a player and never clears a value.
import type {
  Batch,
  BatchWrite,
  Club,
  Rejection,
  SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { OPTIONAL_FIELDS, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { ClubSlice, Potential, Proposal, ProposedRow } from './propose.ts'
import type { RatedCurrentAbility } from '#lib/ratings/compare.ts'
import { newPlayerKey, xiWrites, type StartingXi } from './starting-xi.ts'

/** The proposal's rows, counted as the header and the result notice count them. */
export interface ImportCounts {
  readonly updated: number
  readonly unchanged: number
  readonly added: number
  /** Included ambiguous rows, by name: each blocks the commit until resolved or unticked. */
  readonly ambiguous: readonly string[]
  /** Rows unticked or rejected, by name, in file order. */
  readonly notImported: readonly string[]
}

export function countsOf(proposal: Proposal): ImportCounts {
  const included = (group: ProposedRow['group']) =>
    proposal.rows.filter((r) => r.included && r.group === group)
  const updates = included('update') as Extract<ProposedRow, { group: 'update' }>[]
  return {
    updated: updates.filter((r) => r.diff.length > 0).length,
    unchanged: updates.filter((r) => r.diff.length === 0).length,
    added: included('add').length,
    ambiguous: included('ambiguous').map((r) => r.name),
    notImported: proposal.rows
      .filter((r) => !r.included || r.group === 'rejected')
      .map((r) => r.name),
  }
}

/**
 * Something would be written, nothing ambiguous is left to import, and no row
 * the reload changed is waiting to be checked (ADR 0016 §6). Placing the
 * starting eleven counts, so an unchanged squad can still be placed.
 */
export function canCommit(
  counts: ImportCounts,
  unchecked: readonly string[] = [],
  xi?: StartingXi,
): boolean {
  const placing = xi?.kind === 'placed' && xi.changes
  return (
    counts.ambiguous.length === 0 &&
    unchecked.length === 0 &&
    (counts.updated + counts.added > 0 || placing)
  )
}

/** The starting eleven's placement, and what it reads against. */
export interface XiPlacement {
  readonly xi: StartingXi
  readonly save: SaveBundle
  readonly club: Club
}

/**
 * What the commit bar says blocks Import, or `null` when nothing does (ADR
 * 0016 §6): the ambiguous rows, then the rows the reload changed, by name.
 */
export function blockingText(
  counts: ImportCounts,
  unchecked: readonly string[] = [],
): string | null {
  const ambiguous = counts.ambiguous
  if (ambiguous.length === 0 && unchecked.length === 0) {
    return null
  }
  const parts = [
    ...(ambiguous.length === 0
      ? []
      : [
          `${ambiguous.length} ${ambiguous.length === 1 ? 'ambiguous row' : 'ambiguous rows'} to resolve`,
        ]),
    ...(unchecked.length === 0
      ? []
      : [
          `${unchecked.length} ${unchecked.length === 1 ? 'row' : 'rows'} changed by the reload to check`,
        ]),
  ]
  return `${parts.join(' and ')} before you can import: ${[...ambiguous, ...unchecked].join(', ')}.`
}

/** `8 updated, 3 added, 12 unchanged, 1 not imported: Jon Smith` (ADR 0014 §8). */
export function importNotice(counts: ImportCounts): string {
  const notImported = counts.notImported
  const names = notImported.length > 0 ? `: ${notImported.join(', ')}` : ''
  return `${counts.updated} updated, ${counts.added} added, ${counts.unchanged} unchanged, ${notImported.length} not imported${names}`
}

/**
 * The commit's batch. A new player gets a fresh id and the active club, and
 * carries only the row's supplied fields: the entity's defaults fill the rest
 * when the batch is parsed. An update is the stored player with only the
 * diff's fields changed, on its base version; positions ride along only if the
 * set changed. An unchanged match writes nothing, since an empty update would
 * bump `version` and could raise a false conflict (ADR 0014 §4).
 */
export function buildBatch(proposal: Proposal, slice: ClubSlice, placement?: XiPlacement): Batch {
  return buildCommit(proposal, slice, placement).batch
}

/**
 * The commit's batch, and for each of its writes the index of the file row it
 * came from: `null` for the starting eleven's placement, which no one row owns.
 */
export interface Commit {
  readonly batch: Batch
  readonly rowOf: readonly (number | null)[]
}

export function buildCommit(proposal: Proposal, slice: ClubSlice, placement?: XiPlacement): Commit {
  if (countsOf(proposal).ambiguous.length > 0) {
    throw new Error('an included row is ambiguous')
  }
  const players = new Map(slice.players.map((m) => [m.player.id, m.player]))
  /** Each added row's new player id, for the eleven's depth slots. */
  const added = new Map<string, string>()
  const written = proposal.rows.flatMap((r): { index: number; write: BatchWrite }[] => {
    if (!r.included) {
      return []
    }
    if (r.group === 'add') {
      const id = crypto.randomUUID()
      added.set(newPlayerKey(r.index), id)
      return [{ index: r.index, write: create(r.row!, slice.clubId, id) }]
    }
    if (r.group !== 'update' || r.diff.length === 0) {
      return []
    }
    const row: Record<string, unknown> = { ...players.get(r.player_id)! }
    let positions: readonly string[] | undefined
    for (const change of r.diff) {
      switch (change.field) {
        case 'current_ability':
          Object.assign(row, change.to as RatedCurrentAbility)
          break
        case 'potential': {
          const to = change.to as Potential
          row.potential_floor = to.floor
          row.potential_ceiling = to.ceiling
          break
        }
        case 'positions':
          positions = change.to as readonly string[]
          break
        default:
          row[change.field] = change.to
      }
    }
    const write = {
      op: 'update',
      entity: 'player',
      row,
      ...(positions === undefined ? {} : { positions: [...positions] }),
    } as unknown as BatchWrite
    return [{ index: r.index, write }]
  })
  const placed =
    placement === undefined ? [] : xiWrites(placement.xi, placement.save, placement.club, added)
  return {
    batch: {
      batch_id: crypto.randomUUID(),
      writes: [...written.map((w) => w.write), ...placed],
    },
    rowOf: [...written.map((w) => w.index), ...placed.map(() => null)],
  }
}

/**
 * A refused batch's rejections on the file rows whose writes they refused
 * (ADR 0014 §8's `invalid`): by the write's id, else by its index. One that
 * names no row's write, such as the starting eleven's, is left out.
 */
export function refusedRows(
  commit: Commit,
  rejections: readonly Rejection[],
): Map<number, Rejection[]> {
  const byId = new Map(
    commit.batch.writes.map((w, i) => [(w as { row: { id: string } }).row.id, commit.rowOf[i]!]),
  )
  const rows = new Map<number, Rejection[]>()
  for (const rejection of rejections) {
    const index =
      (rejection.id === null ? undefined : byId.get(rejection.id)) ??
      (rejection.index === null ? undefined : commit.rowOf[rejection.index])
    if (index !== undefined && index !== null) {
      rows.set(index, [...(rows.get(index) ?? []), rejection])
    }
  }
  return rows
}

function create(row: CanonicalRow, clubId: string, id: string): BatchWrite {
  const supplied = Object.fromEntries(
    OPTIONAL_FIELDS.flatMap((field) => (row[field] === undefined ? [] : [[field, row[field]]])),
  )
  return {
    op: 'create',
    entity: 'player',
    row: {
      id,
      club_id: clubId,
      name: row.name,
      current_ability_stars: row.current_ability_stars,
      current_ability_scale: row.current_ability_scale,
      potential_floor: row.potential_floor,
      potential_ceiling: row.potential_ceiling,
      ...supplied,
    },
    positions: [...row.positions],
  } as unknown as BatchWrite
}
