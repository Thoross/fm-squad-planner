import { z } from 'zod'
import { timestampSchema } from '../scalars.js'

/** A server-issued row version: 1 on create, plus one on every write. */
export const versionSchema = z.number().int().min(1, { error: 'A version starts at 1.' })

export const stamps = {
  version: versionSchema.optional(),
  created_at: timestampSchema.optional(),
  updated_at: timestampSchema.optional(),
}
