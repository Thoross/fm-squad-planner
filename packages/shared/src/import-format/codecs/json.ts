// ---------------------------------------------------------------------------
// JSON
// ---------------------------------------------------------------------------

import type { DecodeResult } from './index.js'
import { CANONICAL_FIELDS, type CanonicalRow } from '../schema.js'

function ordered(row: CanonicalRow): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const field of CANONICAL_FIELDS) {
    const value = (row as Record<string, unknown>)[field]
    if (value !== undefined) out[field] = value
  }
  return out
}

/** JSON is a **bare array** of row objects; `positions` is an array. */
export function fromJson(text: string): DecodeResult {
  let value: unknown
  try {
    value = JSON.parse(text.replace(/^﻿/u, ''))
  } catch (error) {
    return {
      ok: false,
      errors: [{ message: `Not valid JSON: ${(error as Error).message}`, line: null }],
    }
  }
  if (!Array.isArray(value)) {
    return {
      ok: false,
      errors: [{ message: 'A JSON import is a list of players: [ {…}, {…} ].', line: null }],
    }
  }
  return { ok: true, rows: value }
}

/** Rows as JSON, columns in format order. */
export function toJson(rows: readonly CanonicalRow[]): string {
  return `${JSON.stringify(rows.map(ordered), null, 2)}\n`
}
