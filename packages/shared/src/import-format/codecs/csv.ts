import { pipe } from '../../utils.js'
import { CANONICAL_FIELDS, type CanonicalField, type CanonicalRow } from '../schema.js'
import type { DecodeResult, ImportFileError } from './index.js'
import { hasColumnsLengthMismatch } from './validatiors/lengthMismatch.js'
import { hasRepeatedColumns } from './validatiors/repeated.js'
import { hasUnknownColumns } from './validatiors/unknown.js'

/** The columns whose CSV cells are numbers. Every other cell is text. */
const NUMERIC_FIELDS: ReadonlySet<CanonicalField> = new Set([
  'current_ability_stars',
  'potential_floor',
  'potential_ceiling',
  'age',
  'transfer_value_low',
  'transfer_value_high',
  'wage_amount',
])

/**
 * The columns whose CSV cells are booleans: `true` or `false`, in any case,
 * since a spreadsheet saves them as `TRUE`/`FALSE`. Anything else stays text
 * and is refused by validation, against its row.
 */
const BOOLEAN_FIELDS: ReadonlySet<CanonicalField> = new Set(['counts_as_foreign'])
const PLAIN_BOOLEAN = /^(?:true|false)$/iu

/** How `positions` is written in one CSV cell: `DCR;DCL;WBR`. */
export const POSITION_SEPARATOR = ';'

const PLAIN_NUMBER = /^-?\d+(?:\.\d+)?$/u
const KNOWN = new Set<string>(CANONICAL_FIELDS)

// ---------------------------------------------------------------------------
// CSV — RFC 4180, UTF-8, a header row of field names
// ---------------------------------------------------------------------------

/** Split RFC 4180 text into records of raw cells, with each record's starting line. */
export const parseCsv = (
  text: string,
):
  | { ok: true; records: { line: number; cells: string[] }[] }
  | { ok: false; error: ImportFileError } => {
  const records: { line: number; cells: string[] }[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let start = 1
  let i = 0
  const src = text.replace(/^﻿/u, '')

  const endRecord = () => {
    cells.push(cell)
    // A record that is one empty cell is a blank line: skipped, not a row.
    if (!(cells.length === 1 && cells[0] === '')) records.push({ line: start, cells })
    cells = []
    cell = ''
  }

  while (i < src.length) {
    const ch = src[i] as string
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"'
          i += 2
          continue
        }
        quoted = false
        i += 1
        const next = src[i]
        if (next !== undefined && next !== ',' && next !== '\n' && next !== '\r') {
          return {
            ok: false,
            error: { message: 'A closing quote must end its cell.', line },
          }
        }
        continue
      }
      if (ch === '\n') line += 1
      cell += ch
      i += 1
      continue
    }
    if (ch === '"') {
      if (cell !== '') {
        return { ok: false, error: { message: 'A quote can only open a cell.', line } }
      }
      quoted = true
      i += 1
    } else if (ch === ',') {
      cells.push(cell)
      cell = ''
      i += 1
    } else if (ch === '\r' || ch === '\n') {
      endRecord()
      i += ch === '\r' && src[i + 1] === '\n' ? 2 : 1
      line += 1
      start = line
    } else {
      cell += ch
      i += 1
    }
  }
  if (quoted) return { ok: false, error: { message: 'A quoted cell is never closed.', line } }
  if (cell !== '' || cells.length > 0) endRecord()
  return { ok: true, records }
}

export const cellValue = (field: CanonicalField, cell: string): unknown => {
  if (cell.trim() === '') return null
  if (field === 'positions') {
    return cell
      .split(POSITION_SEPARATOR)
      .map((code) => code.trim())
      .filter((code) => code !== '')
  }
  if (NUMERIC_FIELDS.has(field) && PLAIN_NUMBER.test(cell.trim())) return Number(cell.trim())
  if (BOOLEAN_FIELDS.has(field) && PLAIN_BOOLEAN.test(cell.trim())) {
    return cell.trim().toLowerCase() === 'true'
  }
  // Anything else stays text — a `£1.2M` reaches validation and is rejected
  // there, against its row, rather than failing the file.
  return cell
}

/**
 * CSV: a header row of field names, in any order. **An unknown column is an
 * error**; an empty cell is `null`; a missing optional column means "not
 * supplied"; numbers are plain (`1200000`, `3.5`); booleans are `true` or
 * `false`.
 */
export const fromCsv = (text: string): DecodeResult => {
  const parsed = parseCsv(text)
  if (!parsed.ok) return { ok: false, errors: [parsed.error] }
  const [header, ...body] = parsed.records
  if (header === undefined) {
    return { ok: false, errors: [{ message: 'The file is empty.', line: null }] }
  }

  const columns = header.cells.map((name) => name.trim())
  const errors: ImportFileError[] = []
  const unknown = columns.filter((name) => !KNOWN.has(name))

  pipe(
    hasUnknownColumns(header, unknown),
    hasRepeatedColumns(header, columns),
    hasColumnsLengthMismatch(body, columns),
  )(errors)

  if (errors.length > 0) return { ok: false, errors }

  const rows = body.map((record) =>
    Object.fromEntries(
      // The width check above guarantees one cell for each column.
      columns.map((name, i) => [name, cellValue(name as CanonicalField, record.cells[i]!)]),
    ),
  )
  return { ok: true, rows }
}

export const csvCell = (value: unknown): string => {
  if (value === undefined || value === null) return ''
  const text = Array.isArray(value) ? value.join(POSITION_SEPARATOR) : String(value)
  return /[",\r\n]/u.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text
}

/**
 * Rows as CSV. The header holds every column any row supplies, in format
 * order; a row that does not supply one gets an empty cell.
 */
export const toCsv = (rows: readonly CanonicalRow[]): string => {
  const present = CANONICAL_FIELDS.filter((field) =>
    rows.some((row) => (row as Record<string, unknown>)[field] !== undefined),
  )
  const columns = present.length > 0 ? present : CANONICAL_FIELDS
  const lines = [
    columns.join(','),
    ...rows.map((row) =>
      columns.map((field) => csvCell((row as Record<string, unknown>)[field])).join(','),
    ),
  ]
  return `${lines.join('\r\n')}\r\n`
}
