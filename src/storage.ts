/**
 * The storage interface's shared half: the wire types both implementations and
 * the API compile against, and the one rule — the version check — they must
 * apply identically.
 *
 * The contract is client ADR 0002 (server ADR 0007), amended by client ADRs
 * 0003 (`outdated`) and 0004 (snapshots), and by server ADR 0009 (the endpoint
 * surface: `WIRE_VERSION`, `is_active` on `SaveSummary`, a conditional
 * `deleteSave`). The conditional-write rule itself is server ADR 0006.
 *
 * Three things to hold on to:
 *
 * - **The interface persists; it does not compute.** Nothing here knows what
 *   Advance Season or depth risk is. A `Batch` is rows, not a command.
 * - **Outcomes are values, failures are errors.** `applied` / `conflict` /
 *   `invalid` come back as a `BatchResult`; `unavailable` / `full` /
 *   `unauthenticated` / `outdated` are a thrown `StorageError`.
 * - **Everything crossing is JSON-plain and `snake_case`.** No `Date`, `Map`,
 *   class instance or proxy — so a value survives `structuredClone`, IndexedDB
 *   and the network unchanged.
 */
import { z } from 'zod';
import {
	ENTITY_SCHEMAS,
	saveBundleSchema,
	saveSchema,
	versionSchema,
	type EntityName,
	type SaveBundle
} from './entities.js';
import {
	rejection,
	rejectionSchema,
	rejectionsFromZodError,
	type Rejection,
	type RejectionContext,
	type ValidationResult
} from './rejection.js';
import { timestampSchema, uuidSchema } from './scalars.js';
import { validateRecord } from './validation/group-a.js';
import { validateSaveBundle } from './validation/group-b.js';

// ---------------------------------------------------------------------------
// Versioning the wire
// ---------------------------------------------------------------------------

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
 */
export const WIRE_VERSION = 3;

/** The request header carrying `WIRE_VERSION`. */
export const WIRE_HEADER = 'FMSP-Wire';

/**
 * A save's revision: bumped once per committed batch, compared by `isCurrent`.
 * Not an entity field — it sits beside the graph, as `save_revisions` sits
 * beside `saves` on the server. Starts at 0 (server ADR 0006).
 */
export const revisionSchema = z.number().int().min(0, { error: 'A revision cannot be negative.' });
export type Revision = z.infer<typeof revisionSchema>;

// ---------------------------------------------------------------------------
// Failures
// ---------------------------------------------------------------------------

/**
 * The four mode-neutral failure kinds. The application reacts to these, never
 * to "IndexedDB failed" or "HTTP 503".
 *
 * | kind | local | remote |
 * |---|---|---|
 * | `unavailable` | storage blocked | network down, 5xx, cold-start timeout, a wire newer than the API |
 * | `full` | browser quota exceeded | the per-user storage cap, or a body over the limit |
 * | `unauthenticated` | never | session expired |
 * | `outdated` | a stored `schema_version` newer than the code | a wire older than the API supports |
 *
 * A kind one implementation never produces is not a mode leak.
 */
export const STORAGE_ERROR_KINDS = ['unavailable', 'full', 'unauthenticated', 'outdated'] as const;
export type StorageErrorKind = (typeof STORAGE_ERROR_KINDS)[number];
export const storageErrorKindSchema = z.enum(STORAGE_ERROR_KINDS);

/**
 * What both implementations reject with. `message` is for logs; the
 * application writes its own user-facing words from `kind`.
 */
export class StorageError extends Error {
	override readonly name = 'StorageError';
	readonly kind: StorageErrorKind;

	constructor(kind: StorageErrorKind, message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.kind = kind;
	}
}

export function isStorageError(value: unknown): value is StorageError {
	return value instanceof StorageError;
}

/** The API's error body: `{ "error": { "kind", "message" } }` (server ADR 0009 section 2). */
export const errorEnvelopeSchema = z.object({
	error: z.object({ kind: storageErrorKindSchema, message: z.string() })
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** A whole save as one nested document plus its revision — one `loadSave`. */
export const loadedSaveSchema = z.object({
	revision: revisionSchema,
	document: saveBundleSchema
});
export type LoadedSave = z.infer<typeof loadedSaveSchema>;

/**
 * One row of `listSaves`. `is_active` is **derived** from the per-user pointer
 * and read-only; it is not a field of `Save`. A local save is always active.
 */
export const saveSummarySchema = saveSchema
	.pick({ id: true, manager_name: true, save_type: true, game_label: true })
	.extend({ is_active: z.boolean() });
export type SaveSummary = z.infer<typeof saveSummarySchema>;

// ---------------------------------------------------------------------------
// The snapshot — the undo record for Advance Season (client ADR 0004)
// ---------------------------------------------------------------------------

/**
 * A small record **the caller writes**, sent with the Advance Season batch. It
 * holds only what an undo must find: no ages, no copy of the club, no label.
 * The undo itself is an ordinary batch built above the interface.
 */
export const snapshotSchema = z
	.object({
		kind: z.literal('advance_season'),
		club_id: uuidSchema,
		previous_season_id: uuidSchema.nullable(),
		created_season_id: uuidSchema,
		aged_player_ids: z.array(uuidSchema),
		taken_at: timestampSchema
	})
	.refine((snapshot) => snapshot.previous_season_id !== snapshot.created_season_id, {
		error: 'The season an advance created cannot also be the one it left.',
		path: ['created_season_id']
	})
	.refine(
		(snapshot) => new Set(snapshot.aged_player_ids).size === snapshot.aged_player_ids.length,
		{
			error: 'A player is aged once per advance.',
			path: ['aged_player_ids']
		}
	);
export type Snapshot = z.infer<typeof snapshotSchema>;

// ---------------------------------------------------------------------------
// Writing: the batch
// ---------------------------------------------------------------------------

/**
 * The entities a batch writes. `player_position` is not one: it has no id and
 * no version, and a player's set travels **with the player** — replaced
 * wholesale on the player's create or update, guarded by the player's version
 * (server ADR 0006).
 */
export const BATCH_ENTITIES = [
	'save',
	'club',
	'season',
	'player',
	'formation',
	'formation_position',
	'depth_slot',
	'transfer_plan',
	'transfer_plan_sale',
	'transfer_plan_target'
] as const satisfies readonly EntityName[];
export type BatchEntity = (typeof BATCH_ENTITIES)[number];

/**
 * The save row is only ever **updated** by a batch. It is created by
 * `createSave` and deleted by `deleteSave`, both outside batches.
 */
export const CREATABLE_ENTITIES = BATCH_ENTITIES.filter(
	(entity): entity is Exclude<BatchEntity, 'save'> => entity !== 'save'
) as [Exclude<BatchEntity, 'save'>, ...Exclude<BatchEntity, 'save'>[]];
export type CreatableEntity = Exclude<BatchEntity, 'save'>;

/** A row of an entity, as its schema parses it. */
export type EntityRow<E extends EntityName> = z.infer<(typeof ENTITY_SCHEMAS)[E]>;

/** Slot codes replacing a player's whole position set. Absent means unchanged. */
type PositionsField<E extends BatchEntity> = E extends 'player'
	? { readonly positions?: readonly string[] }
	: { readonly positions?: never };

/** A create carries **no** `version`: that is what makes it a create. */
export type CreateWrite = {
	[E in CreatableEntity]: {
		readonly op: 'create';
		readonly entity: E;
		readonly row: Omit<EntityRow<E>, 'version'>;
	} & PositionsField<E>;
}[CreatableEntity];

/** An update carries the whole row, with the **base** `version` it is conditional on. */
export type UpdateWrite = {
	[E in BatchEntity]: {
		readonly op: 'update';
		readonly entity: E;
		readonly row: EntityRow<E> & { readonly version: number };
	} & PositionsField<E>;
}[BatchEntity];

/** A delete names the row and the base `version` it is conditional on. */
export type DeleteWrite = {
	[E in CreatableEntity]: {
		readonly op: 'delete';
		readonly entity: E;
		readonly id: string;
		readonly version: number;
	};
}[CreatableEntity];

export type BatchWrite = CreateWrite | UpdateWrite | DeleteWrite;

/**
 * One user action's writes, applied atomically or not at all, scoped to one
 * save.
 *
 * - **`batch_id` is minted by the caller**, once, when the batch is built. A
 *   retry resends the same `Batch`, so the idempotency key is the same.
 * - **`snapshot`** stores the undo record in the batch's transaction,
 *   replacing any existing one. **`consume_snapshot`** deletes it in the
 *   batch's transaction — an undo, or a batch that made the undo moot. A
 *   batch never carries both.
 * - A row is written **at most once** per batch.
 */
export interface Batch {
	readonly batch_id: string;
	readonly writes: readonly BatchWrite[];
	readonly snapshot?: Snapshot;
	readonly consume_snapshot?: true;
}

/** The id a write touches. */
export function writeId(write: BatchWrite): string {
	return write.op === 'delete' ? write.id : write.row.id;
}

const writeEnvelopeSchema = z.discriminatedUnion('op', [
	z.strictObject({
		op: z.literal('create'),
		entity: z.enum(CREATABLE_ENTITIES),
		row: z.record(z.string(), z.unknown()),
		positions: z.array(z.string()).optional()
	}),
	z.strictObject({
		op: z.literal('update'),
		entity: z.enum(BATCH_ENTITIES),
		row: z.record(z.string(), z.unknown()),
		positions: z.array(z.string()).optional()
	}),
	z.strictObject({
		op: z.literal('delete'),
		entity: z.enum(CREATABLE_ENTITIES),
		id: uuidSchema,
		version: versionSchema
	})
]);

const batchEnvelopeSchema = z.strictObject({
	batch_id: uuidSchema,
	writes: z.array(writeEnvelopeSchema).min(1, { error: 'A batch writes at least one row.' }),
	snapshot: z.unknown().optional(),
	consume_snapshot: z.literal(true).optional()
});

/**
 * **Group A for a batch** — what can be judged with the batch alone.
 *
 * Every row through its entity's Group A rules (shapes, vocabularies, the
 * catalogue), a create without a `version` and an update or delete with one,
 * each row once, a player's position set drawn from real slot codes, and the
 * snapshot's shape — taken or consumed, never both.
 *
 * A rejection's `index` is the write's position in `batch.writes`. Returns the
 * parsed batch, with each row's defaults applied, or every rejection found.
 *
 * Group B is `validateSaveAfterBatch`, against the save as the batch would
 * leave it.
 */
export function validateBatch(input: unknown): ValidationResult<Batch> {
	const envelope = batchEnvelopeSchema.safeParse(input);
	if (!envelope.success) {
		return { ok: false, rejections: rejectionsFromZodError(envelope.error, { entity: 'batch' }) };
	}

	const found: Rejection[] = [];
	const writes: BatchWrite[] = [];
	const touched = new Set<string>();

	for (const [index, write] of envelope.data.writes.entries()) {
		const id = write.op === 'delete' ? write.id : write.row['id'];
		const context: RejectionContext = {
			entity: write.entity,
			id: typeof id === 'string' ? id : null,
			index
		};

		const key = `${write.entity}:${String(id)}`;
		if (touched.has(key)) {
			found.push(
				rejection(context, 'duplicate', 'This row is written twice in one change.', ['id'])
			);
		}
		touched.add(key);

		if (write.op === 'delete') {
			writes.push(write as DeleteWrite);
			continue;
		}

		const hasVersion = write.row['version'] !== undefined;
		if (write.op === 'create' && hasVersion) {
			found.push(
				rejection(
					context,
					'shape',
					'A new row carries no version; one with a version is an update.',
					['version']
				)
			);
		}
		if (write.op === 'update' && !hasVersion) {
			found.push(
				rejection(context, 'shape', 'An update needs the version it was based on.', ['version'])
			);
		}

		const parsed = validateRecord(write.entity, write.row, index);
		if (!parsed.ok) {
			found.push(...parsed.rejections);
			continue;
		}

		let positions: string[] | undefined;
		if (write.positions !== undefined) {
			if (write.entity !== 'player') {
				found.push(
					rejection(context, 'shape', 'Only a player carries a position set.', ['positions'])
				);
				continue;
			}
			positions = [];
			for (const slot_code of write.positions) {
				const position = validateRecord(
					'player_position',
					{ player_id: (parsed.value as EntityRow<'player'>).id, slot_code },
					index
				);
				if (!position.ok) found.push(...position.rejections);
				else if (positions.includes(slot_code)) {
					found.push(
						rejection(context, 'duplicate', `${slot_code} is in this player's positions twice.`, [
							'positions'
						])
					);
				} else positions.push(slot_code);
			}
		}

		writes.push({
			op: write.op,
			entity: write.entity,
			row: parsed.value,
			...(positions === undefined ? {} : { positions })
		} as BatchWrite);
	}

	const { snapshot: rawSnapshot, consume_snapshot } = envelope.data;
	let snapshot: Snapshot | undefined;
	if (rawSnapshot !== undefined && consume_snapshot === true) {
		found.push(
			rejection({ entity: 'batch' }, 'shape', 'One change cannot both take an undo and use it.', [
				'consume_snapshot'
			])
		);
	}
	if (rawSnapshot !== undefined) {
		const parsed = snapshotSchema.safeParse(rawSnapshot);
		if (parsed.success) snapshot = parsed.data;
		else found.push(...rejectionsFromZodError(parsed.error, { entity: 'snapshot' }));
	}

	if (found.length > 0) return { ok: false, rejections: found };

	return {
		ok: true,
		value: {
			batch_id: envelope.data.batch_id,
			writes,
			...(snapshot === undefined ? {} : { snapshot }),
			...(consume_snapshot === undefined ? {} : { consume_snapshot })
		},
		rejections: []
	};
}

/**
 * **Group B for a batch**, against the save **as the batch would leave it** —
 * not just the batch's rows: a depth slot is valid only if its player is in
 * the club, and the player may not be in the batch.
 *
 * Every save-wide invariant (`validateSaveBundle`), plus the snapshot's: its
 * club and aged players exist, and `created_season_id` is a season of that
 * club **created by this same batch**.
 *
 * Computing `after` is the implementation's job — SQL on the server, the local
 * implementation's own apply in the browser.
 */
export function validateSaveAfterBatch(batch: Batch, after: SaveBundle): readonly Rejection[] {
	const found: Rejection[] = [...validateSaveBundle(after)];
	const snapshot = batch.snapshot;
	if (snapshot === undefined) return found;

	const context: RejectionContext = { entity: 'snapshot', id: null, label: null, index: null };
	if (!after.clubs.some((club) => club.id === snapshot.club_id)) {
		found.push(
			rejection(context, 'missing_parent', 'This undo names a club that is not in the save.', [
				'club_id'
			])
		);
	}

	const players = new Set(after.players.map((player) => player.id));
	for (const [index, id] of snapshot.aged_player_ids.entries()) {
		if (!players.has(id)) {
			found.push(
				rejection(context, 'missing_parent', 'This undo names a player who is not in the save.', [
					'aged_player_ids',
					index
				])
			);
		}
	}

	const created = batch.writes.find(
		(write): write is Extract<CreateWrite, { entity: 'season' }> =>
			write.op === 'create' &&
			write.entity === 'season' &&
			write.row.id === snapshot.created_season_id
	);
	if (created === undefined) {
		found.push(
			rejection(
				context,
				'missing_parent',
				'This undo names a season the same change does not create.',
				['created_season_id']
			)
		);
	} else if (created.row.club_id !== snapshot.club_id) {
		found.push(
			rejection(context, 'wrong_club', 'The season this undo names belongs to another club.', [
				'created_season_id'
			])
		);
	}

	return found;
}

// ---------------------------------------------------------------------------
// The version check — one rule, written once (server ADR 0006)
// ---------------------------------------------------------------------------

/** A stored row and its current version, as an implementation finds it. */
export interface StoredRow<E extends BatchEntity = BatchEntity> {
	readonly version: number;
	readonly row: EntityRow<E>;
}

/** How the version check asks an implementation what it holds. */
export type StoredRowLookup = <E extends BatchEntity>(
	entity: E,
	id: string
) => StoredRow<E> | undefined;

/** A refused row whose stored version is not the base: the current row comes back. */
export type StaleRow = {
	[E in BatchEntity]: {
		readonly reason: 'stale';
		readonly entity: E;
		readonly id: string;
		readonly current: EntityRow<E>;
	};
}[BatchEntity];

/** A refused update to a row deleted elsewhere. Never re-inserted. */
export interface GoneRow {
	readonly reason: 'gone';
	readonly entity: BatchEntity;
	readonly id: string;
}

export type ConflictRow = StaleRow | GoneRow;

/** A row's version after the batch applies. Deleted rows are not listed. */
export interface WrittenVersion {
	readonly entity: BatchEntity;
	readonly id: string;
	readonly version: number;
}

export type VersionCheck =
	| { readonly ok: true; readonly versions: readonly WrittenVersion[] }
	| { readonly ok: false; readonly rows: readonly ConflictRow[] };

/**
 * Decide, for every write in a batch, whether it applies — server ADR 0006's
 * table, which both the local implementation and the API run:
 *
 * | op | row at base | row at another version | row missing |
 * |---|---|---|---|
 * | create | — | **stale** | inserted, version 1 |
 * | update | applied, version + 1 | **stale** | **gone** |
 * | delete | deleted | **stale** | success (idempotent) |
 *
 * **Any refused row refuses the whole batch**, and every refused row is
 * reported, not only the first. On success it returns each written row's new
 * version, which the `applied` result carries.
 *
 * It checks against the rows **before** the batch, which is why a row may be
 * written only once per batch. It neither applies nor validates: run
 * `validateBatch` first and `validateSaveAfterBatch` on the result.
 */
export function checkBatchVersions(batch: Batch, lookup: StoredRowLookup): VersionCheck {
	const rows: ConflictRow[] = [];
	const versions: WrittenVersion[] = [];

	for (const write of batch.writes) {
		const id = writeId(write);
		const stored = lookup(write.entity, id);
		const stale = () =>
			rows.push({ reason: 'stale', entity: write.entity, id, current: stored!.row } as StaleRow);

		switch (write.op) {
			case 'create':
				if (stored !== undefined) stale();
				else versions.push({ entity: write.entity, id, version: 1 });
				break;
			case 'update':
				if (stored === undefined) rows.push({ reason: 'gone', entity: write.entity, id });
				else if (stored.version !== write.row.version) stale();
				else versions.push({ entity: write.entity, id, version: stored.version + 1 });
				break;
			case 'delete':
				if (stored !== undefined && stored.version !== write.version) stale();
				break;
		}
	}

	return rows.length > 0 ? { ok: false, rows } : { ok: true, versions };
}

/** Where each batch entity's rows live in a `SaveBundle`. */
const BUNDLE_COLLECTIONS = {
	club: 'clubs',
	season: 'seasons',
	player: 'players',
	formation: 'formations',
	formation_position: 'formation_positions',
	depth_slot: 'depth_slots',
	transfer_plan: 'transfer_plans',
	transfer_plan_sale: 'transfer_plan_sales',
	transfer_plan_target: 'transfer_plan_targets'
} as const satisfies Record<CreatableEntity, keyof SaveBundle>;

/**
 * A `StoredRowLookup` over a whole save — the local implementation's, and any
 * test's.
 *
 * A stored row with no `version` is treated as version 0, which no write can
 * carry: every create or update against it is `stale` rather than silently
 * overwriting a row of unknown provenance.
 */
export function bundleLookup(bundle: SaveBundle): StoredRowLookup {
	const index = new Map<string, { version?: number | undefined }>();
	index.set(`save:${bundle.save.id}`, bundle.save);
	for (const [entity, collection] of Object.entries(BUNDLE_COLLECTIONS)) {
		for (const row of bundle[collection] as ReadonlyArray<{ id: string; version?: number }>) {
			index.set(`${entity}:${row.id}`, row);
		}
	}
	return <E extends BatchEntity>(entity: E, id: string) => {
		const row = index.get(`${entity}:${id}`);
		if (row === undefined) return undefined;
		return { version: row.version ?? 0, row: row as EntityRow<E> };
	};
}

// ---------------------------------------------------------------------------
// Outcomes
// ---------------------------------------------------------------------------

/**
 * The expected outcomes of a write — values, not errors, because a conflict is
 * normal under conditional writes.
 *
 * - **`applied`**: each written row's new `version` and the save's new
 *   `revision`.
 * - **`conflict`**: every refused row, `stale` with the current row or
 *   `gone`, and the save's current `revision`. **The caller always reloads the
 *   whole save**; the current rows are there to tell the user what changed,
 *   not to merge.
 * - **`invalid`**: the package's per-row rejections. The caller validated
 *   first, so this means a bug or a tampered client.
 *
 * Every outcome carries the `batch_id` it answers.
 */
export type BatchResult =
	| {
			readonly outcome: 'applied';
			readonly batch_id: string;
			readonly revision: Revision;
			readonly versions: readonly WrittenVersion[];
	  }
	| {
			readonly outcome: 'conflict';
			readonly batch_id: string;
			readonly revision: Revision;
			readonly rows: readonly ConflictRow[];
	  }
	| {
			readonly outcome: 'invalid';
			readonly batch_id: string;
			readonly rejections: readonly Rejection[];
	  };

const batchEntitySchema = z.enum(BATCH_ENTITIES);

const staleRowSchema = z.union(
	BATCH_ENTITIES.map((entity) =>
		z.object({
			reason: z.literal('stale'),
			entity: z.literal(entity),
			id: uuidSchema,
			current: ENTITY_SCHEMAS[entity]
		})
	) as unknown as readonly [z.ZodType<StaleRow>, ...z.ZodType<StaleRow>[]]
);

const conflictRowSchema: z.ZodType<ConflictRow> = z.union([
	staleRowSchema,
	z.object({ reason: z.literal('gone'), entity: batchEntitySchema, id: uuidSchema })
]);

/** The wire form of a `BatchResult` — the body of a `200`/`201`, `409` or `422`. */
export const batchResultSchema: z.ZodType<BatchResult> = z.discriminatedUnion('outcome', [
	z.object({
		outcome: z.literal('applied'),
		batch_id: uuidSchema,
		revision: revisionSchema,
		versions: z.array(
			z.object({ entity: batchEntitySchema, id: uuidSchema, version: versionSchema })
		)
	}),
	z.object({
		outcome: z.literal('conflict'),
		batch_id: uuidSchema,
		revision: revisionSchema,
		rows: z.array(conflictRowSchema)
	}),
	z.object({
		outcome: z.literal('invalid'),
		batch_id: uuidSchema,
		rejections: z.array(rejectionSchema)
	})
]);

/**
 * `deleteSave`'s outcome. Deleting is conditional on the caller's revision
 * (server ADR 0009 section 5): a save that moved since it was loaded is a
 * `conflict` carrying the current revision, and the caller reloads and asks
 * again. A save already gone counts as `deleted`.
 */
export type DeleteSaveResult =
	{ readonly outcome: 'deleted' } | { readonly outcome: 'conflict'; readonly revision: Revision };

/** The wire form of `deleteSave`'s `409` body. */
export const deleteSaveConflictSchema = z.object({
	outcome: z.literal('conflict'),
	revision: revisionSchema
});

// ---------------------------------------------------------------------------
// Requests with no batch of their own
// ---------------------------------------------------------------------------

/** `POST /v1/saves` — a whole save under one batch key; idempotent on retry. */
export const createSaveRequestSchema = z.object({
	batch_id: uuidSchema,
	document: saveBundleSchema
});
export type CreateSaveRequest = z.infer<typeof createSaveRequestSchema>;

/** `PUT /v1/active-save` — unconditional, last-write-wins, no batch key. */
export const setActiveSaveRequestSchema = z.object({ save_id: uuidSchema });

/**
 * `POST /v1/capacity-check` — the UTF-8 length of the document's JSON.
 * Advisory: `createSave` enforces the cap itself. Remote-only, so not on
 * `SaveStore`.
 */
export const capacityCheckRequestSchema = z.object({ bytes: z.number().int().min(0) });

// ---------------------------------------------------------------------------
// The interface
// ---------------------------------------------------------------------------

/**
 * The storage interface: one contract, two implementations — local (the
 * browser) and remote (the API). A feature written against it works in either
 * mode without knowing which.
 *
 * Every operation is async in both modes. Expected outcomes resolve as values;
 * failures reject with a `StorageError`. Only JSON-plain values cross, and the
 * caller generates every id.
 *
 * There is no `restoreSnapshot`: an undo is an `applyBatch` carrying
 * `consume_snapshot` (client ADR 0004).
 */
export interface SaveStore {
	/** Local: zero or one. */
	listSaves(): Promise<SaveSummary[]>;
	/** The whole graph and its revision, in one read. Never includes the snapshot. */
	loadSave(saveId: string): Promise<LoadedSave>;
	/** A new save from a whole document — also the upload. Idempotent on `batchId`. */
	createSave(document: SaveBundle, batchId: string): Promise<BatchResult>;
	/** Conditional on the caller's loaded revision. */
	deleteSave(saveId: string, revision: Revision): Promise<DeleteSaveResult>;
	/** Cross-save, outside batches, unconditional. */
	setActiveSave(saveId: string): Promise<void>;
	/** The cheap staleness check, made on focus and visibility. */
	isCurrent(saveId: string, revision: Revision): Promise<boolean>;
	/** One user action's rows. Assumes no other batch is in flight for this save. */
	applyBatch(saveId: string, batch: Batch): Promise<BatchResult>;
	/** The save's one undo record, or `null`. */
	getSnapshot(saveId: string): Promise<Snapshot | null>;
}
