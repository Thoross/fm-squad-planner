import { z } from 'zod'
import { timestampSchema, uuidSchema } from '../scalars.js'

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
    taken_at: timestampSchema,
  })
  .refine((snapshot) => snapshot.previous_season_id !== snapshot.created_season_id, {
    error: 'The season an advance created cannot also be the one it left.',
    path: ['created_season_id'],
  })
  .refine(
    (snapshot) => new Set(snapshot.aged_player_ids).size === snapshot.aged_player_ids.length,
    {
      error: 'A player is aged once per advance.',
      path: ['aged_player_ids'],
    },
  )
export type Snapshot = z.infer<typeof snapshotSchema>
