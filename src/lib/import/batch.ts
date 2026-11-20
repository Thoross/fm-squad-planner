// What a commit sends (ADR 0014 §6): one batch for every included row that
// isn't rejected, once no included row is ambiguous. An import only adds: it
// never deletes a player and never clears a value.
import type { Batch, BatchWrite } from '@thoross/fm-squad-planner-shared'
import { OPTIONAL_FIELDS, type CanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { ClubSlice, Potential, Proposal, ProposedRow } from './propose.ts'
import type { RatedCurrentAbility } from '#lib/ratings/compare.ts'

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

/** Something would be written, and nothing ambiguous is left to import. */
export function canCommit(counts: ImportCounts): boolean {
  return counts.ambiguous.length === 0 && counts.updated + counts.added > 0
}

/** What the commit bar says blocks Import, or `null` when nothing does (ADR 0016 §6). */
export function blockingText(counts: ImportCounts): string | null {
  const names = counts.ambiguous
  if (names.length === 0) {
    return null
  }
  const rows = names.length === 1 ? 'ambiguous row' : 'ambiguous rows'
  return `${names.length} ${rows} to resolve before you can import: ${names.join(', ')}.`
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
export function buildBatch(proposal: Proposal, slice: ClubSlice): Batch {
  if (countsOf(proposal).ambiguous.length > 0) {
    throw new Error('an included row is ambiguous')
  }
  const players = new Map(slice.players.map((m) => [m.player.id, m.player]))
  const writes = proposal.rows.flatMap((r): BatchWrite[] => {
    if (!r.included) {
      return []
    }
    if (r.group === 'add') {
      return [create(r.row!, slice.clubId)]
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
    return [
      {
        op: 'update',
        entity: 'player',
        row,
        ...(positions === undefined ? {} : { positions: [...positions] }),
      } as unknown as BatchWrite,
    ]
  })
  return { batch_id: crypto.randomUUID(), writes }
}

function create(row: CanonicalRow, clubId: string): BatchWrite {
  const supplied = Object.fromEntries(
    OPTIONAL_FIELDS.flatMap((field) => (row[field] === undefined ? [] : [[field, row[field]]])),
  )
  return {
    op: 'create',
    entity: 'player',
    row: {
      id: crypto.randomUUID(),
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
