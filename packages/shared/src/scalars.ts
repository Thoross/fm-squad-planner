/**
 * The field-level shapes every entity is built from — Group A's primitives.
 *
 * Each one mirrors a CHECK constraint in the server's DDL. The constraint is
 * the integrity guarantee; these are what *report* the problem to a user
 * before the write (server ADR 0002: "The database enforces structural
 * invariants; the shared module reports").
 */
import { z } from 'zod'

/**
 * A client-generated UUID. Every record's primary key is created wherever the
 * record is created and preserved by the server, so uploading a save is an
 * upsert rather than an insert — which is why the columns have no default and
 * an id is never optional.
 */
export const uuidSchema = z.uuid({ error: 'Needs a UUID.' })

/** Text that must carry something once trimmed — `check (length(btrim(x)) > 0)`. */
export const nonEmptyTextSchema = z.string().trim().min(1, { error: 'Cannot be blank.' })

/**
 * Stars: 0–5 in half steps, stored as the same number the UI shows.
 * Mirrors `numeric(2,1)` plus `check (x between 0 and 5 and x * 2 = trunc(x * 2))`.
 */
export const starsSchema = z
  .number({ error: 'Needs a star rating.' })
  .min(0, { error: 'Cannot be below 0 stars.' })
  .max(5, { error: 'Cannot be above 5 stars.' })
  .refine((value) => Number.isInteger(value * 2), {
    error: 'Stars go in half steps — 3 or 3.5, not 3.2.',
  })

/**
 * A calendar date as `YYYY-MM-DD`, and a real one: `2027-02-30` is rejected.
 * Contract expiry is judged by comparing dates against a season's actual
 * range, so a date that does not exist would silently skew that comparison.
 */
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, { error: 'Needs a date as YYYY-MM-DD.' })
  .refine(
    (value) => {
      const parsed = new Date(`${value}T00:00:00Z`)
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value)
    },
    { error: 'Not a real date.' },
  )

/** A server-set timestamp. Client clocks are never trusted for ordering. */
export const timestampSchema = z.iso.datetime({
  offset: true,
  error: 'Needs an ISO 8601 timestamp.',
})

/** Money as FM reports it — `numeric(14,2)`, never negative, no minor-unit convention. */
export const moneySchema = z
  .number({ error: 'Needs an amount.' })
  .min(0, { error: 'Cannot be negative.' })
  .refine((value) => Number.isFinite(value) && Number.isInteger(Math.round(value * 100)), {
    error: 'Amounts carry at most two decimal places.',
  })

/** A non-negative whole number — the registration limits. */
export const countSchema = z
  .number()
  .int({ error: 'Needs a whole number.' })
  .min(0, { error: 'Cannot be negative.' })

/** A display currency: a 3-letter code, presentational only. Nothing converts. */
export const currencyCodeSchema = z
  .string()
  .length(3, { error: 'Needs a three-letter currency code.' })

/** `null` means absent and is meaningful; `undefined` means "not supplied". */
export function nullable<T extends z.ZodType>(schema: T) {
  return schema.nullable().default(null)
}
