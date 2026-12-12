// Apply a checked batch to a save document — the local store's stand-in for
// the server's SQL, including what the server's foreign keys do on delete.
// Pure: no IndexedDB, and the input bundle is never mutated.
import type {
  Batch,
  BatchEntity,
  SaveBundle,
  WrittenVersion,
} from '@thoross/fm-squad-planner-shared'

/** Where each entity's rows live in a `SaveBundle`. */
export const COLLECTION = {
  club: 'clubs',
  season: 'seasons',
  player: 'players',
  formation: 'formations',
  formation_position: 'formation_positions',
  depth_slot: 'depth_slots',
  transfer_plan: 'transfer_plans',
  transfer_plan_sale: 'transfer_plan_sales',
  transfer_plan_target: 'transfer_plan_targets',
} as const satisfies Record<Exclude<BatchEntity, 'save'>, keyof SaveBundle>

type Collection = (typeof COLLECTION)[keyof typeof COLLECTION]
type Row = { id: string; version: number; [field: string]: unknown }
type Draft = Omit<SaveBundle, Collection> & { [C in Collection]: Row[] }

/**
 * What a delete takes with it, mirroring the server's foreign keys (server
 * ADRs 0001 and 0002): child rows are deleted, and pointers are set to null.
 * No cascade reaches a player from the formation side.
 */
const CASCADES: Record<
  Exclude<BatchEntity, 'save'>,
  { children: [Collection, string][]; pointers: [Collection | 'save', string][] }
> = {
  club: {
    children: [
      ['seasons', 'club_id'],
      ['players', 'club_id'],
      ['formations', 'club_id'],
    ],
    pointers: [['save', 'active_club_id']],
  },
  season: {
    children: [['transfer_plans', 'season_id']],
    pointers: [['clubs', 'active_season_id']],
  },
  player: {
    children: [
      ['depth_slots', 'player_id'],
      ['transfer_plan_sales', 'player_id'],
    ],
    pointers: [['transfer_plan_targets', 'signed_player_id']],
  },
  formation: {
    children: [['formation_positions', 'formation_id']],
    pointers: [['clubs', 'active_formation_id']],
  },
  formation_position: { children: [['depth_slots', 'formation_position_id']], pointers: [] },
  depth_slot: { children: [], pointers: [] },
  transfer_plan: {
    children: [
      ['transfer_plan_sales', 'plan_id'],
      ['transfer_plan_targets', 'plan_id'],
    ],
    pointers: [],
  },
  transfer_plan_sale: { children: [], pointers: [] },
  transfer_plan_target: { children: [], pointers: [] },
}

const ENTITY_OF = Object.fromEntries(
  Object.entries(COLLECTION).map(([entity, collection]) => [collection, entity]),
) as Record<Collection, Exclude<BatchEntity, 'save'>>

/**
 * The save as `batch` leaves it. `versions` is the version check's answer for
 * each written row. A row a cascade nulls a pointer on gets one version more,
 * as the server's version trigger gives it, even when the batch writes it too
 * (server ADR 0006).
 */
export function applyBatchToBundle(
  bundle: SaveBundle,
  batch: Batch,
  versions: readonly WrittenVersion[],
  now: string,
): SaveBundle {
  const draft = structuredClone(bundle) as unknown as Draft
  const versionOf = new Map(versions.map((v) => [`${v.entity}:${v.id}`, v.version]))

  for (const write of batch.writes) {
    if (write.op === 'delete') {
      deleteRow(draft, write.entity, write.id, now)
      continue
    }
    const key = `${write.entity}:${write.row.id}`
    const version = versionOf.get(key)
    if (version === undefined) {
      throw new Error(`no version for ${key}`)
    }
    const stamps =
      write.op === 'create' ? { created_at: now, updated_at: now } : { updated_at: now }
    const row = { ...structuredClone(write.row), ...stamps, version } as Row

    if (write.entity === 'save') {
      draft.save = row as unknown as SaveBundle['save']
    } else {
      const rows = draft[COLLECTION[write.entity]]
      const at = rows.findIndex((r) => r.id === row.id)
      if (at === -1) {
        rows.push(row)
      } else {
        rows[at] = row
      }
    }

    if (write.entity === 'player' && write.positions !== undefined) {
      draft.player_positions = [
        ...draft.player_positions.filter((p) => p.player_id !== row.id),
        ...write.positions.map((slot_code) => ({ player_id: row.id, slot_code })),
      ]
    }
  }
  return draft as unknown as SaveBundle
}

/**
 * The save with one row deleted and the cascades the server's foreign keys
 * would run, for the state layer's optimistic copy. Unlike a stored delete it
 * stamps nothing: a nulled pointer's new version is the authority's to set,
 * and the optimistic copy reloads to learn it.
 */
export function deleteFromBundle(
  bundle: SaveBundle,
  entity: Exclude<BatchEntity, 'save'>,
  id: string,
): SaveBundle {
  const draft = structuredClone(bundle) as unknown as Draft
  deleteRow(draft, entity, id, null)
  return draft as unknown as SaveBundle
}

/** `now` is null for an optimistic delete, which leaves versions and stamps alone. */
function deleteRow(
  draft: Draft,
  entity: Exclude<BatchEntity, 'save'>,
  id: string,
  now: string | null,
): void {
  const collection = COLLECTION[entity]
  if (!draft[collection].some((r) => r.id === id)) {
    return
  }
  draft[collection] = draft[collection].filter((r) => r.id !== id)
  if (entity === 'player') {
    draft.player_positions = draft.player_positions.filter((p) => p.player_id !== id)
  }

  const { children, pointers } = CASCADES[entity]
  for (const [pointerCollection, field] of pointers) {
    const rows: Row[] =
      pointerCollection === 'save' ? [draft.save as unknown as Row] : draft[pointerCollection]
    for (const row of rows) {
      if (row[field] !== id) {
        continue
      }
      row[field] = null
      if (now !== null) {
        row.version += 1
        row.updated_at = now
      }
    }
  }
  for (const [childCollection, field] of children) {
    for (const child of draft[childCollection].filter((r) => r[field] === id)) {
      deleteRow(draft, ENTITY_OF[childCollection], child.id, now)
    }
  }
}
