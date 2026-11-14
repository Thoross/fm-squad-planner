/**
 * CSV and JSON: **one format, two decoders** (server ADR 0008 §4).
 *
 * Each decoder turns a file's text into plain objects for the one
 * `canonicalRowSchema`; neither validates a row. A decoder fails only when the
 * file itself cannot be read as rows — malformed JSON, a CSV header with an
 * unknown column — because then no row can be trusted. Everything per-row is
 * `validateCanonicalRows`'s job, so a bad row never sinks the good ones.
 *
 * There is no format version (§5): a stale file fails loudly here or in
 * validation and is regenerated, not migrated.
 */
import { CANONICAL_FIELDS, type CanonicalField, type CanonicalRow } from './schema.js';

/** Why a file could not be read as rows. `line` is 1-based, where there is one. */
export interface ImportFileError {
	readonly message: string;
	readonly line: number | null;
}

export type DecodeResult =
	| { readonly ok: true; readonly rows: readonly unknown[] }
	| { readonly ok: false; readonly errors: readonly ImportFileError[] };

/** The columns whose CSV cells are numbers. Every other cell is text. */
const NUMERIC_FIELDS: ReadonlySet<CanonicalField> = new Set([
	'current_ability_stars',
	'potential_floor',
	'potential_ceiling',
	'age',
	'transfer_value_low',
	'transfer_value_high',
	'wage_amount'
]);

/**
 * The columns whose CSV cells are booleans: `true` or `false`, in any case,
 * since a spreadsheet saves them as `TRUE`/`FALSE`. Anything else stays text
 * and is refused by validation, against its row.
 */
const BOOLEAN_FIELDS: ReadonlySet<CanonicalField> = new Set(['counts_as_foreign']);
const PLAIN_BOOLEAN = /^(?:true|false)$/iu;

/** How `positions` is written in one CSV cell: `DCR;DCL;WBR`. */
export const POSITION_SEPARATOR = ';';

const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/u;
const KNOWN = new Set<string>(CANONICAL_FIELDS);

// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

/** JSON is a **bare array** of row objects; `positions` is an array. */
export function fromJson(text: string): DecodeResult {
	let value: unknown;
	try {
		value = JSON.parse(text.replace(/^﻿/u, ''));
	} catch (error) {
		return {
			ok: false,
			errors: [{ message: `Not valid JSON: ${(error as Error).message}`, line: null }]
		};
	}
	if (!Array.isArray(value)) {
		return {
			ok: false,
			errors: [{ message: 'A JSON import is a list of players: [ {…}, {…} ].', line: null }]
		};
	}
	return { ok: true, rows: value };
}

/** Rows as JSON, columns in format order. */
export function toJson(rows: readonly CanonicalRow[]): string {
	return `${JSON.stringify(rows.map(ordered), null, 2)}\n`;
}

// ---------------------------------------------------------------------------
// CSV — RFC 4180, UTF-8, a header row of field names
// ---------------------------------------------------------------------------

/** Split RFC 4180 text into records of raw cells, with each record's starting line. */
function parseCsv(
	text: string
):
	| { ok: true; records: { line: number; cells: string[] }[] }
	| { ok: false; error: ImportFileError } {
	const records: { line: number; cells: string[] }[] = [];
	let cells: string[] = [];
	let cell = '';
	let quoted = false;
	let line = 1;
	let start = 1;
	let i = 0;
	const src = text.replace(/^﻿/u, '');

	const endRecord = () => {
		cells.push(cell);
		// A record that is one empty cell is a blank line: skipped, not a row.
		if (!(cells.length === 1 && cells[0] === '')) records.push({ line: start, cells });
		cells = [];
		cell = '';
	};

	while (i < src.length) {
		const ch = src[i] as string;
		if (quoted) {
			if (ch === '"') {
				if (src[i + 1] === '"') {
					cell += '"';
					i += 2;
					continue;
				}
				quoted = false;
				i += 1;
				const next = src[i];
				if (next !== undefined && next !== ',' && next !== '\n' && next !== '\r') {
					return {
						ok: false,
						error: { message: 'A closing quote must end its cell.', line }
					};
				}
				continue;
			}
			if (ch === '\n') line += 1;
			cell += ch;
			i += 1;
			continue;
		}
		if (ch === '"') {
			if (cell !== '') {
				return { ok: false, error: { message: 'A quote can only open a cell.', line } };
			}
			quoted = true;
			i += 1;
		} else if (ch === ',') {
			cells.push(cell);
			cell = '';
			i += 1;
		} else if (ch === '\r' || ch === '\n') {
			endRecord();
			i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1;
			line += 1;
			start = line;
		} else {
			cell += ch;
			i += 1;
		}
	}
	if (quoted) return { ok: false, error: { message: 'A quoted cell is never closed.', line } };
	if (cell !== '' || cells.length > 0) endRecord();
	return { ok: true, records };
}

function cellValue(field: CanonicalField, cell: string): unknown {
	if (cell.trim() === '') return null;
	if (field === 'positions') {
		return cell
			.split(POSITION_SEPARATOR)
			.map((code) => code.trim())
			.filter((code) => code !== '');
	}
	if (NUMERIC_FIELDS.has(field) && PLAIN_NUMBER.test(cell.trim())) return Number(cell.trim());
	if (BOOLEAN_FIELDS.has(field) && PLAIN_BOOLEAN.test(cell.trim())) {
		return cell.trim().toLowerCase() === 'true';
	}
	// Anything else stays text — a `£1.2M` reaches validation and is rejected
	// there, against its row, rather than failing the file.
	return cell;
}

/**
 * CSV: a header row of field names, in any order. **An unknown column is an
 * error**; an empty cell is `null`; a missing optional column means "not
 * supplied"; numbers are plain (`1200000`, `3.5`); booleans are `true` or
 * `false`.
 */
export function fromCsv(text: string): DecodeResult {
	const parsed = parseCsv(text);
	if (!parsed.ok) return { ok: false, errors: [parsed.error] };
	const [header, ...body] = parsed.records;
	if (header === undefined) {
		return { ok: false, errors: [{ message: 'The file is empty.', line: null }] };
	}

	const columns = header.cells.map((name) => name.trim());
	const errors: ImportFileError[] = [];
	const unknown = columns.filter((name) => !KNOWN.has(name));
	if (unknown.length > 0) {
		errors.push({
			message: `Unknown column${unknown.length === 1 ? '' : 's'}: ${unknown.join(', ')}.`,
			line: header.line
		});
	}
	const repeated = columns.filter((name, i) => columns.indexOf(name) !== i);
	if (repeated.length > 0) {
		errors.push({
			message: `Column listed twice: ${[...new Set(repeated)].join(', ')}.`,
			line: header.line
		});
	}
	for (const record of body) {
		if (record.cells.length !== columns.length) {
			errors.push({
				message: `Has ${record.cells.length} cells, but the header has ${columns.length}.`,
				line: record.line
			});
		}
	}
	if (errors.length > 0) return { ok: false, errors };

	const rows = body.map((record) =>
		Object.fromEntries(
			columns.map((name, i) => [name, cellValue(name as CanonicalField, record.cells[i] ?? '')])
		)
	);
	return { ok: true, rows };
}

function csvCell(value: unknown): string {
	if (value === undefined || value === null) return '';
	const text = Array.isArray(value) ? value.join(POSITION_SEPARATOR) : String(value);
	return /[",\r\n]/u.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
}

/**
 * Rows as CSV. The header holds every column any row supplies, in format
 * order; a row that does not supply one gets an empty cell.
 */
export function toCsv(rows: readonly CanonicalRow[]): string {
	const present = CANONICAL_FIELDS.filter((field) =>
		rows.some((row) => (row as Record<string, unknown>)[field] !== undefined)
	);
	const columns = present.length > 0 ? present : CANONICAL_FIELDS;
	const lines = [
		columns.join(','),
		...rows.map((row) =>
			columns.map((field) => csvCell((row as Record<string, unknown>)[field])).join(',')
		)
	];
	return `${lines.join('\r\n')}\r\n`;
}

function ordered(row: CanonicalRow): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const field of CANONICAL_FIELDS) {
		const value = (row as Record<string, unknown>)[field];
		if (value !== undefined) out[field] = value;
	}
	return out;
}
