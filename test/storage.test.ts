/**
 * The storage interface's shared half.
 *
 * The version check is the load-bearing test here: both the local
 * implementation and the API decide stale / gone / apply with it, so every cell
 * of server ADR 0006's table is pinned below. If the two sides ever disagreed,
 * two tabs on one local save could clobber each other while the server refused
 * the same write — or the reverse.
 */
import { describe, expect, it } from 'vitest';
import {
	STORAGE_ERROR_KINDS,
	StorageError,
	WIRE_VERSION,
	batchResultSchema,
	bundleLookup,
	checkBatchVersions,
	isStorageError,
	loadedSaveSchema,
	saveSchema,
	saveSummarySchema,
	snapshotSchema,
	validateBatch,
	validateSaveAfterBatch,
	type Batch,
	type SaveBundle,
	type Snapshot
} from '../src/index.js';
import { ids, outfieldPositionIds, soundSave } from './fixtures/save.js';

const batchId = '00000000-0000-4000-8000-0000000000b1';
const newSeason = '00000000-0000-4000-8000-0000000000c1';

/** The sound save, as an implementation holds it: every row persisted at version 1. */
function persisted(): SaveBundle {
	const save = soundSave();
	const stamp = <T extends object>(row: T) => Object.assign(row, { version: 1 });
	stamp(save.save);
	for (const key of [
		'clubs',
		'seasons',
		'players',
		'formations',
		'formation_positions',
		'depth_slots',
		'transfer_plans',
		'transfer_plan_sales',
		'transfer_plan_targets'
	] as const) {
		for (const row of save[key]) stamp(row);
	}
	return save;
}

/** A persisted row: the type an update demands, which only a stored row has. */
type Persisted<T> = T & { version: number };
const persistedRow = <T>(row: T) => row as Persisted<T>;

function keeper(save: SaveBundle) {
	return persistedRow(save.players.find((player) => player.id === ids.keeper)!);
}

function batch(writes: Batch['writes'], extra: Partial<Batch> = {}): Batch {
	return { batch_id: batchId, writes, ...extra };
}

describe('the wire', () => {
	it('is at WIRE_VERSION 2, since counts_as_foreign joined the player', () => {
		expect(WIRE_VERSION).toBe(2);
	});

	it('has four failure kinds, outdated among them', () => {
		expect(STORAGE_ERROR_KINDS).toEqual(['unavailable', 'full', 'unauthenticated', 'outdated']);
		const error = new StorageError('outdated', 'stored schema_version 3 > 2');
		expect(isStorageError(error)).toBe(true);
		expect(error.kind).toBe('outdated');
		expect(error).toBeInstanceOf(Error);
	});
});

describe('version marks persistence', () => {
	it('is optional on an entity, and must be a positive integer', () => {
		const save = soundSave();
		expect(saveSchema.safeParse(save.save).success).toBe(true);
		expect(saveSchema.safeParse({ ...save.save, version: 3 }).success).toBe(true);
		expect(saveSchema.safeParse({ ...save.save, version: 0 }).success).toBe(false);
	});

	it('is not on the save as is_active; SaveSummary carries is_active', () => {
		const save = soundSave().save;
		expect(saveSchema.parse({ ...save, is_active: true })).not.toHaveProperty('is_active');
		expect(saveSummarySchema.parse({ ...save, is_active: true, display_currency: 'GBP' })).toEqual({
			id: save.id,
			manager_name: save.manager_name,
			save_type: save.save_type,
			game_label: save.game_label,
			is_active: true
		});
	});

	it('loads a save as a document beside its revision', () => {
		const loaded = loadedSaveSchema.parse({ revision: 7, document: persisted() });
		expect(loaded.revision).toBe(7);
		expect(loaded.document.save.version).toBe(1);
	});
});

describe('validateBatch — Group A for a batch', () => {
	it('accepts a well-formed update and applies the row’s defaults', () => {
		const save = persisted();
		const row = { ...keeper(save), name: 'B. Keeper' };
		const result = validateBatch(batch([{ op: 'update', entity: 'player', row }]));
		expect(result.ok).toBe(true);
	});

	it('refuses a create that carries a version, and an update that does not', () => {
		const save = persisted();
		const { version: _drop, ...unversioned } = keeper(save);
		const result = validateBatch(
			batch([
				{ op: 'create', entity: 'player', row: keeper(save) },
				{ op: 'update', entity: 'player', row: { ...unversioned, id: ids.defender } as never }
			])
		);
		expect(result.ok).toBe(false);
		expect(result.rejections.map((r) => [r.index, r.path])).toEqual([
			[0, ['version']],
			[1, ['version']]
		]);
	});

	it('refuses a save create or delete — those are createSave and deleteSave', () => {
		const save = persisted();
		expect(
			validateBatch(batch([{ op: 'create', entity: 'save', row: save.save } as never])).ok
		).toBe(false);
		expect(
			validateBatch(batch([{ op: 'delete', entity: 'save', id: ids.save, version: 1 } as never])).ok
		).toBe(false);
	});

	it('refuses a row written twice in one batch', () => {
		const save = persisted();
		const result = validateBatch(
			batch([
				{ op: 'update', entity: 'player', row: keeper(save) },
				{ op: 'delete', entity: 'player', id: ids.keeper, version: 1 }
			])
		);
		expect(result.rejections.map((r) => r.rule)).toEqual(['duplicate']);
	});

	it('runs every row through its entity’s Group A rules', () => {
		const save = persisted();
		const result = validateBatch(
			batch([
				{ op: 'update', entity: 'player', row: { ...keeper(save), current_ability_stars: 3.2 } }
			])
		);
		expect(result.rejections[0]).toMatchObject({ entity: 'player', rule: 'shape', index: 0 });
	});

	it('refuses an update that lowers potential under the stored current ability', () => {
		// An update carries the whole row, so the field it leaves alone is the
		// stored one — and the pair is judged together (client ADR 0016 §8).
		const save = persisted();
		const stored = keeper(save);
		expect(stored.current_ability_scale).toBe('first_team');
		const lowered = {
			...stored,
			potential_floor: stored.current_ability_stars - 1,
			potential_ceiling: stored.current_ability_stars - 0.5
		};
		const result = validateBatch(batch([{ op: 'update', entity: 'player', row: lowered }]));
		expect(result.rejections).toMatchObject([
			{ entity: 'player', rule: 'ca_above_potential', index: 0, path: ['current_ability_stars'] }
		]);
	});

	it('refuses moving a Cup Goalkeeper off GK until the same write changes playing time', () => {
		// The stored playing time is judged against the new best position.
		const save = persisted();
		const stored = {
			...keeper(save),
			best_position: 'GK',
			playing_time: 'cup_goalkeeper' as const
		};
		const moved = validateBatch(
			batch([{ op: 'update', entity: 'player', row: { ...stored, best_position: 'DC' } }])
		);
		expect(moved.rejections).toMatchObject([
			{ entity: 'player', rule: 'playing_time_not_for_position', index: 0, path: ['playing_time'] }
		]);
		const both = validateBatch(
			batch([
				{
					op: 'update',
					entity: 'player',
					row: { ...stored, best_position: 'DC', playing_time: 'squad_player' }
				}
			])
		);
		expect(both.ok).toBe(true);
	});

	it('takes a player’s position set as slot codes, checked against the catalogue', () => {
		const save = persisted();
		const ok = validateBatch(
			batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK'] }])
		);
		expect(ok.ok && ok.value.writes[0]).toMatchObject({ positions: ['GK'] });

		const bad = validateBatch(
			batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK', 'GK', 'XX'] }])
		);
		expect(bad.rejections.map((r) => r.rule).sort()).toEqual(['duplicate', 'slot_code_unknown']);
	});

	it('refuses a position set on anything but a player', () => {
		const save = persisted();
		const result = validateBatch(
			batch([
				{
					op: 'update',
					entity: 'club',
					row: persistedRow(save.clubs[0]!),
					positions: ['GK']
				} as never
			])
		);
		expect(result.rejections[0]).toMatchObject({ rule: 'shape', path: ['positions'] });
	});

	it('refuses an empty batch and a batch with unknown fields', () => {
		expect(validateBatch(batch([])).ok).toBe(false);
		expect(validateBatch({ ...batch([]), consume_snapshots: true }).ok).toBe(false);
	});

	it('refuses a batch that both takes and consumes a snapshot', () => {
		const save = persisted();
		const result = validateBatch(
			batch([{ op: 'update', entity: 'player', row: keeper(save) }], {
				snapshot: snapshotFor([]),
				consume_snapshot: true
			})
		);
		expect(result.rejections.map((r) => r.entity)).toEqual(['batch']);
	});
});

function snapshotFor(aged: string[]): Snapshot {
	return {
		kind: 'advance_season',
		club_id: ids.club,
		previous_season_id: ids.season,
		created_season_id: newSeason,
		aged_player_ids: aged,
		taken_at: '2027-06-30T18:00:00Z'
	};
}

describe('the snapshot', () => {
	it('is a small record with no ages and no label', () => {
		expect(snapshotSchema.safeParse(snapshotFor([ids.keeper])).success).toBe(true);
		expect(snapshotSchema.safeParse({ ...snapshotFor([]), previous_season_id: null }).success).toBe(
			true
		);
	});

	it('refuses a player aged twice, and a season that is both left and created', () => {
		expect(snapshotSchema.safeParse(snapshotFor([ids.keeper, ids.keeper])).success).toBe(false);
		expect(
			snapshotSchema.safeParse({ ...snapshotFor([]), previous_season_id: newSeason }).success
		).toBe(false);
	});

	describe('Group B, against the save the batch leaves', () => {
		/** Advance Season, crudely: a new season, the pointer moved, the keeper aged. */
		function advance(): { batch: Batch; after: SaveBundle } {
			const before = persisted();
			const season = {
				...before.seasons[0]!,
				id: newSeason,
				label: '2027/28',
				start_date: '2027-07-01',
				end_date: '2028-06-30'
			};
			const { version: _v, ...created } = season;
			const club = persistedRow({ ...before.clubs[0]!, active_season_id: newSeason });
			const aged = { ...keeper(before), age: (keeper(before).age ?? 20) + 1 };
			const advanceBatch = batch(
				[
					{ op: 'create', entity: 'season', row: created },
					{ op: 'update', entity: 'club', row: club },
					{ op: 'update', entity: 'player', row: aged }
				],
				{ snapshot: snapshotFor([ids.keeper]) }
			);
			const after = persisted();
			after.seasons.push(season);
			after.clubs[0] = club;
			return { batch: advanceBatch, after };
		}

		it('passes a sound Advance Season', () => {
			const { batch: b, after } = advance();
			expect(validateBatch(b).ok).toBe(true);
			expect(validateSaveAfterBatch(b, after)).toEqual([]);
		});

		it('refuses a created_season_id the same batch does not create', () => {
			const { batch: b, after } = advance();
			const withoutCreate = { ...b, writes: b.writes.slice(1) };
			expect(validateSaveAfterBatch(withoutCreate, after)[0]).toMatchObject({
				entity: 'snapshot',
				path: ['created_season_id']
			});
		});

		it('refuses a club or aged player that is not in the save', () => {
			const { batch: b, after } = advance();
			const ghost = '00000000-0000-4000-8000-0000000000d1';
			const found = validateSaveAfterBatch(
				{ ...b, snapshot: { ...b.snapshot!, aged_player_ids: [ghost] } },
				after
			);
			expect(found.map((r) => r.path)).toEqual([['aged_player_ids', 0]]);
		});

		it('also runs every save-wide invariant', () => {
			const { batch: b, after } = advance();
			after.depth_slots[0]!.rank = 2;
			expect(validateSaveAfterBatch(b, after).map((r) => r.rule)).toEqual(['rank_gap']);
		});
	});
});

describe('formation_size, judged on the end state (client ADR 0019 §5)', () => {
	/** Apply a batch's formation writes the crude way, which is all these tests need. */
	function leave(writes: Batch['writes']): { batch: Batch; after: SaveBundle } {
		const after = persisted();
		const key = { formation: 'formations', formation_position: 'formation_positions' } as const;
		for (const write of writes) {
			if (write.entity !== 'formation' && write.entity !== 'formation_position') continue;
			const rows = after[key[write.entity]] as Array<{ id: string; version?: number }>;
			const id = write.op === 'delete' ? write.id : write.row.id;
			const kept = rows.filter((row) => row.id !== id);
			if (write.op !== 'delete') kept.push({ ...write.row, version: 1 });
			(after as Record<string, unknown>)[key[write.entity]] = kept;
		}
		return { batch: batch(writes), after };
	}

	const sizeRule = ({ batch: b, after }: { batch: Batch; after: SaveBundle }) =>
		validateSaveAfterBatch(b, after).filter((r) => r.rule === 'formation_size');

	const position = (id: string) =>
		persistedRow(persisted().formation_positions.find((p) => p.id === id)!);

	it('passes a formation created with its eleven positions in one batch', () => {
		const formation = '00000000-0000-4000-8000-0000000000f0';
		const positions = persisted().formation_positions.map(({ version: _v, ...p }, n) => ({
			...p,
			id: `00000000-0000-4000-8000-0000000000f${(n + 1).toString(16)}`,
			formation_id: formation
		}));
		const writes: Batch['writes'] = [
			{
				op: 'create',
				entity: 'formation',
				row: { id: formation, club_id: ids.club, name: '4-4-2', sort_order: 1 }
			},
			...positions.map((row) => ({
				op: 'create' as const,
				entity: 'formation_position' as const,
				row
			}))
		];
		expect(validateBatch(batch(writes)).ok).toBe(true);
		expect(sizeRule(leave(writes))).toEqual([]);
	});

	it('refuses a batch that deletes a position without adding one', () => {
		const writes: Batch['writes'] = [
			{ op: 'delete', entity: 'formation_position', id: outfieldPositionIds[9]!, version: 1 }
		];
		expect(sizeRule(leave(writes))).toMatchObject([
			{ entity: 'formation', id: ids.formation, rule: 'formation_size' }
		]);
	});

	it('passes a shape change that swaps three codes in one batch', () => {
		// 4-2-3-1 → 4-3-3: the two holding midfielders and the AMC become DM, MCR, MCL.
		const swaps = [
			[
				outfieldPositionIds[4]!,
				'DM',
				'Defensive Midfield',
				'Defensive Midfielder',
				'Defensive Midfielder'
			],
			[
				outfieldPositionIds[5]!,
				'MCR',
				'Central Midfield',
				'Central Midfielder',
				'Central Midfielder'
			],
			[
				outfieldPositionIds[7]!,
				'MCL',
				'Central Midfield',
				'Central Midfielder',
				'Central Midfielder'
			]
		] as const;
		const writes: Batch['writes'] = swaps.map(
			([id, slot_code, position_group, in_possession_role, out_of_possession_role]) => ({
				op: 'update',
				entity: 'formation_position',
				row: {
					...position(id),
					slot_code,
					position_group,
					in_possession_role,
					out_of_possession_role
				}
			})
		);
		expect(validateBatch(batch(writes)).ok).toBe(true);
		expect(sizeRule(leave(writes))).toEqual([]);
	});

	it('passes deleting a formation along with its positions', () => {
		const save = persisted();
		const writes: Batch['writes'] = [
			{ op: 'delete', entity: 'formation', id: ids.formation, version: 1 },
			...save.formation_positions.map((p) => ({
				op: 'delete' as const,
				entity: 'formation_position' as const,
				id: p.id,
				version: 1
			}))
		];
		expect(sizeRule(leave(writes))).toEqual([]);
	});
});

describe('checkBatchVersions — server ADR 0006’s table, cell by cell', () => {
	const fresh = '00000000-0000-4000-8000-0000000000e1';

	function check(write: Batch['writes'][number], mutate?: (save: SaveBundle) => void) {
		const save = persisted();
		mutate?.(save);
		return checkBatchVersions(batch([write]), bundleLookup(save));
	}

	describe('create', () => {
		it('row missing → inserted at version 1', () => {
			const { version: _v, ...row } = { ...keeper(persisted()), id: fresh };
			expect(check({ op: 'create', entity: 'player', row })).toEqual({
				ok: true,
				versions: [{ entity: 'player', id: fresh, version: 1 }]
			});
		});

		it('row exists → stale, with the current row', () => {
			const { version: _v, ...row } = keeper(persisted());
			const result = check({ op: 'create', entity: 'player', row });
			expect(result).toMatchObject({
				ok: false,
				rows: [{ reason: 'stale', entity: 'player', id: ids.keeper, current: { version: 1 } }]
			});
		});
	});

	describe('update', () => {
		it('row at base → applied at version + 1', () => {
			expect(check({ op: 'update', entity: 'player', row: keeper(persisted()) })).toEqual({
				ok: true,
				versions: [{ entity: 'player', id: ids.keeper, version: 2 }]
			});
		});

		it('row at another version → stale, with the current row', () => {
			const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
				Object.assign(keeper(save), { version: 4, name: 'Changed Elsewhere' });
			});
			expect(result).toMatchObject({
				ok: false,
				rows: [{ reason: 'stale', current: { version: 4, name: 'Changed Elsewhere' } }]
			});
		});

		it('row missing → gone, never re-inserted', () => {
			const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
				save.players = save.players.filter((player) => player.id !== ids.keeper);
			});
			expect(result).toEqual({
				ok: false,
				rows: [{ reason: 'gone', entity: 'player', id: ids.keeper }]
			});
		});

		it('covers the save row too', () => {
			const save = persisted();
			expect(check({ op: 'update', entity: 'save', row: persistedRow(save.save) })).toMatchObject({
				ok: true
			});
		});
	});

	describe('delete', () => {
		it('row at base → deleted, and lists no new version', () => {
			expect(check({ op: 'delete', entity: 'player', id: ids.keeper, version: 1 })).toEqual({
				ok: true,
				versions: []
			});
		});

		it('row at another version → stale', () => {
			expect(check({ op: 'delete', entity: 'player', id: ids.keeper, version: 9 })).toMatchObject({
				ok: false,
				rows: [{ reason: 'stale' }]
			});
		});

		it('row missing → success, idempotently', () => {
			expect(check({ op: 'delete', entity: 'player', id: fresh, version: 1 })).toEqual({
				ok: true,
				versions: []
			});
		});
	});

	it('refuses the whole batch and reports every refused row, not the first', () => {
		const save = persisted();
		const result = checkBatchVersions(
			batch([
				{ op: 'update', entity: 'club', row: persistedRow(save.clubs[0]!) },
				{ op: 'update', entity: 'player', row: { ...keeper(save), version: 3 } },
				{ op: 'delete', entity: 'season', id: ids.season, version: 2 }
			]),
			bundleLookup(save)
		);
		expect(result.ok).toBe(false);
		expect(!result.ok && result.rows.map((row) => row.entity)).toEqual(['player', 'season']);
	});

	it('treats a stored row with no version as unwritable rather than as missing', () => {
		const result = check({ op: 'update', entity: 'player', row: keeper(persisted()) }, (save) => {
			delete (keeper(save) as { version?: number }).version;
		});
		expect(result).toMatchObject({ ok: false, rows: [{ reason: 'stale' }] });
	});
});

describe('BatchResult on the wire', () => {
	it('round-trips each outcome through JSON', () => {
		const save = persisted();
		const outcomes = [
			{
				outcome: 'applied',
				batch_id: batchId,
				revision: 4,
				versions: [{ entity: 'player', id: ids.keeper, version: 2 }]
			},
			{
				outcome: 'conflict',
				batch_id: batchId,
				revision: 5,
				rows: [
					{ reason: 'stale', entity: 'player', id: ids.keeper, current: keeper(save) },
					{ reason: 'gone', entity: 'season', id: ids.season }
				]
			},
			{
				outcome: 'invalid',
				batch_id: batchId,
				rejections: [
					{
						entity: 'depth_slot',
						id: ids.slot,
						label: 'A. Keeper',
						index: 0,
						rule: 'rank_gap',
						path: ['rank'],
						message: 'Ranks run from 1 with no gaps.'
					}
				]
			}
		];
		for (const outcome of outcomes) {
			const wire = JSON.parse(JSON.stringify(outcome));
			expect(batchResultSchema.parse(wire)).toEqual(outcome);
		}
	});

	it('checks a stale row’s current value against its own entity', () => {
		const wire = {
			outcome: 'conflict',
			batch_id: batchId,
			revision: 5,
			rows: [{ reason: 'stale', entity: 'player', id: ids.keeper, current: { id: ids.keeper } }]
		};
		expect(batchResultSchema.safeParse(wire).success).toBe(false);
	});

	it('survives structuredClone unchanged — it is JSON-plain', () => {
		const save = persisted();
		const b = batch([{ op: 'update', entity: 'player', row: keeper(save), positions: ['GK'] }], {
			snapshot: snapshotFor([ids.keeper])
		});
		expect(structuredClone(b)).toEqual(b);
	});
});
