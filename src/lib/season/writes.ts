// The season batches' row writes, conditional on the version each row was
// loaded with.
import type { BatchWrite, CreatableEntity, EntityRow } from '@thoross/fm-squad-planner-shared'

type Stored = { readonly id: string; readonly version?: number }

function versionOf(row: Stored): number {
  if (row.version === undefined) {
    throw new Error(`${row.id} is not stored yet`)
  }
  return row.version
}

/** An update of `row` with `change`, on the version it was loaded with. */
export function updateOf<E extends 'club' | 'player'>(
  entity: E,
  row: EntityRow<E>,
  change: Partial<EntityRow<E>>,
): BatchWrite {
  return {
    op: 'update',
    entity,
    row: { ...row, ...change, version: versionOf(row) },
  } as BatchWrite
}

/** A delete of `row`, on the version it was loaded with. */
export function deleteOf(entity: CreatableEntity, row: Stored): BatchWrite {
  return { op: 'delete', entity, id: row.id, version: versionOf(row) }
}
