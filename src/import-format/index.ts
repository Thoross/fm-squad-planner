/**
 * The canonical import format — **not yet decided.**
 *
 * The subpath exists so that both consumers can be wired against it now and
 * the shape can land without a packaging change. What goes in it is
 * `Server Issues/server-half/issues/10-canonical-import-format.md`, which was
 * unblocked by client ticket 02 and is open on the server map at the time this
 * package was published.
 *
 * When that ticket resolves, the schema lands here and the rejection shape it
 * produces is the one already exported from the package root — the review
 * screen and the API error body share it (client ADR 0001).
 *
 * Nothing imports this yet. It deliberately exports no placeholder schema: a
 * stub that parsed something would be a shape nobody decided, and the first
 * consumer to build against it would make it real by accident.
 */

/** Where the format is decided, for a reader who lands here looking for it. */
export const IMPORT_FORMAT_TICKET =
	'Server Issues/server-half/issues/10-canonical-import-format.md' as const;

/** Whether this subpath yet carries a schema. `false` until server ticket 10 lands. */
export const IMPORT_FORMAT_DECIDED = false as const;
