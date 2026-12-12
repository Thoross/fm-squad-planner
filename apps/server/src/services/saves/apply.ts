// The save as a batch leaves it, computed in memory so Group B can judge it
// before any SQL runs (ADR 0032 §2). It mirrors the client's local store
// (fm-squad-planner-client, src/lib/storage/local/apply.ts), which mirrors this
// schema's foreign keys, so both implementations judge the same end state and
// the conformance suite gets the same answer from each. Versions and stamps are
// left alone: Group B reads neither, and the database sets both.
//
// Pure: the input bundle is never mutated.

import type { Batch, BatchEntity, SaveBundle } from '@thoross/fm-squad-planner-shared'

type Child = Exclude<BatchEntity, 'save'>
type Collection = Exclude<keyof SaveBundle, 'save' | 'player_positions'>
type Row = { id: string; [field: string]: unknown }
type Draft = Omit<SaveBundle, Collection | 'save'> & { save: Row } & { [C in Collection]: Row[] }

export const COLLECTION: Record<Child, Collection> = {
  club: 'clubs',
  season: 'seasons',
  player: 'players',
  formation: 'formations',
  formation_position: 'formation_positions',
  depth_slot: 'depth_slots',
  transfer_plan: 'transfer_plans',
  transfer_plan_sale: 'transfer_plan_sales',
  transfer_plan_target: 'transfer_plan_targets',
}

// What a delete takes with it, as the foreign keys in migration 0003 do: child
// rows are deleted, and pointers are set to null. Nothing reaches a player from
// the formation side.
export const CASCADES: Record<
  Child,
  { children: [Child, string][]; pointers: [Collection | 'save', string][] }
> = {
  club: {
    children: [
      ['season', 'club_id'],
      ['player', 'club_id'],
      ['formation', 'club_id'],
    ],
    pointers: [['save', 'active_club_id']],
  },
  season: { children: [['transfer_plan', 'season_id']], pointers: [['clubs', 'active_season_id']] },
  player: {
    children: [
      ['depth_slot', 'player_id'],
      ['transfer_plan_sale', 'player_id'],
    ],
    pointers: [['transfer_plan_targets', 'signed_player_id']],
  },
  formation: {
    children: [['formation_position', 'formation_id']],
    pointers: [['clubs', 'active_formation_id']],
  },
  formation_position: { children: [['depth_slot', 'formation_position_id']], pointers: [] },
  depth_slot: { children: [], pointers: [] },
  transfer_plan: {
    children: [
      ['transfer_plan_sale', 'plan_id'],
      ['transfer_plan_target', 'plan_id'],
    ],
    pointers: [],
  },
  transfer_plan_sale: { children: [], pointers: [] },
  transfer_plan_target: { children: [], pointers: [] },
}

const deleteRow = (draft: Draft, entity: Child, id: string): void => {
  const collection = COLLECTION[entity]
  if (!draft[collection].some((row) => row.id === id)) return
  draft[collection] = draft[collection].filter((row) => row.id !== id)
  if (entity === 'player') {
    draft.player_positions = draft.player_positions.filter((p) => p.player_id !== id)
  }
  const { children, pointers } = CASCADES[entity]
  for (const [holder, field] of pointers) {
    for (const row of holder === 'save' ? [draft.save] : draft[holder]) {
      if (row[field] === id) row[field] = null
    }
  }
  for (const [child, field] of children) {
    for (const row of draft[COLLECTION[child]].filter((r) => r[field] === id)) {
      deleteRow(draft, child, row.id)
    }
  }
}

// Writes apply in the batch's order, as the local store applies them.
export const applyToBundle = (bundle: SaveBundle, batch: Batch): SaveBundle => {
  const draft = structuredClone(bundle) as unknown as Draft
  for (const write of batch.writes) {
    if (write.op === 'delete') {
      deleteRow(draft, write.entity, write.id)
      continue
    }
    const row = structuredClone(write.row) as Row
    if (write.entity === 'save') {
      draft.save = row
    } else {
      const rows = draft[COLLECTION[write.entity]]
      const at = rows.findIndex((r) => r.id === row.id)
      if (at === -1) rows.push(row)
      else rows[at] = row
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
