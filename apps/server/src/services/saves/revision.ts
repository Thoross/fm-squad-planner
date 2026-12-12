import type { Tx } from '../../db/client.js'

// A save's revision (ADR 0006), or undefined when the caller holds no such
// save: row-level security hides another user's, so it reads as missing.
//
// `lock` holds the row until the transaction ends:
// - `share` holds off a batch's bump, so whatever is read alongside matches;
// - `update` takes the row for a batch, so batches on one save serialise.
export const readRevision = async (
  tx: Tx,
  saveId: string,
  lock?: 'share' | 'update',
): Promise<number | undefined> => {
  const { rows } = await tx.query<{ revision: string }>(
    `select revision from save_revisions where save_id = $1${lock ? ` for ${lock}` : ''}`,
    [saveId],
  )
  return rows.length === 0 ? undefined : Number(rows[0]!.revision)
}

// A save's ETag is its revision, quoted (ADR 0009 §1).
export const etagOf = (revision: number): string => `"${revision}"`

// The entity tags a conditional header names (RFC 9110 §8.8.3), read as save
// revisions. Tags not shaped like `"<revision>"` are dropped. A weak tag
// counts as its strong form: the client takes the revision from the loaded
// body, and a proxy that compresses may weaken the ETag it saw.
export interface Tags {
  wildcard: boolean
  revisions: Set<number>
}

export const readTags = (header: string | undefined): Tags => {
  const tags: Tags = { wildcard: false, revisions: new Set() }
  for (const part of header?.split(',') ?? []) {
    const tag = part.trim()
    if (tag === '*') tags.wildcard = true
    const match = /^(?:W\/)?"(0|[1-9]\d*)"$/.exec(tag)
    if (match) tags.revisions.add(Number(match[1]))
  }
  return tags
}
