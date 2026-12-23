// ---------------------------------------------------------------------------
// Versioning the wire
// ---------------------------------------------------------------------------

import { z } from 'zod'

/**
 * The wire's version — sent on every request as `FMSP-Wire: <n>` (server ADR
 * 0009 section 3).
 *
 * **Bump it only when the shape of a request or response changes**, never for
 * a validator, catalogue entry or message: those bump this package's version
 * and nothing else. A bump ships the API first, expand-then-contract.
 *
 * **An added entity field is a shape change**, even a nullable one with a
 * default. Entity schemas strip unknown keys, so across a mismatch the field
 * is lost, not refused: an API without it drops what a newer client sends,
 * and an older client writes a player back without it, resetting the stored
 * value to the default. Neither is an error, so it can only be fenced off here.
 *
 * - `1` — the storage contract (shared `0.2.0`).
 * - `2` — `counts_as_foreign` on the player (shared `0.4.0`, client ADR 0021).
 *   An API at 2 sets `min_supported` to 2 as well. Accepting 1 would let an
 *   older client reset the field on every player it saves.
 * - `3` — a target's `name` becomes nullable (shared `0.5.0`, client ADR 0023
 *   §3). **A widened field is a shape change too**, in the other direction: a
 *   client at 2 parses `name` as required text, so one nameless target makes
 *   it refuse the whole save on load. An API at 3 sets `min_supported` to 3,
 *   so no client that would refuse a row it can be served is still let in.
 * - `4` — a target's expected wage (shared `0.6.0`, client ADR 0030). An API at
 *   4 sets `min_supported` to 4: a client at 3 strips the two fields, and its
 *   next update to the target, or Undo's re-create of it, would clear them.
 * - `5` — a save's `name`, and the saves list's `name`, `edited_at`, `club_name`
 *   and `season_label` (shared `0.8.0`, client ADR 0031 §§3, 4). An API at 5
 *   sets `min_supported` to 5: a client at 4 strips the name, so its next
 *   update to the save and its `createSave` would both be refused.
 */
export const WIRE_VERSION = 5

/** The request header carrying `WIRE_VERSION`. */
export const WIRE_HEADER = 'FMSP-Wire'

/**
 * A save's revision: bumped once per committed batch, compared by `isCurrent`.
 * Not an entity field — it sits beside the graph, as `save_revisions` sits
 * beside `saves` on the server. Starts at 0 (server ADR 0006).
 */
export const revisionSchema = z.number().int().min(0, { error: 'A revision cannot be negative.' })
export type Revision = z.infer<typeof revisionSchema>
