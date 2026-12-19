// Plain fixtures for the import specs: a club's players and the file rows
// that are matched against them, built through the package's own schemas.
import { ENTITY_SCHEMAS, type Player } from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { validateCanonicalRow } from '@thoross/fm-squad-planner-shared/import-format'
import type { FileRow } from '#lib/import/decode.ts'
import type { ClubSlice } from '#lib/import/propose.ts'
import type { PlayerWithPositions } from '#lib/players/squad.ts'
import { id } from '#specs/fixtures/utils.ts'

export const CLUB = id()

/** A stored first-team 3★, potential 3–4, at DC, unless told otherwise. */
export function member(
  name: string,
  fields: Partial<Player> = {},
  positions: readonly SlotCode[] = ['DC'],
): PlayerWithPositions {
  const player = ENTITY_SCHEMAS.player.parse({
    id: id(),
    club_id: CLUB,
    name,
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
    version: 1,
    ...fields,
  })
  return { player, positions }
}

export function slice(...players: PlayerWithPositions[]): ClubSlice {
  return { clubId: CLUB, players, currency: 'GBP' }
}

/** A raw row as a file holds it: the same 3★ DC unless told otherwise. */
export function raw(name: string, fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    name,
    positions: ['DC'],
    current_ability_stars: 3,
    current_ability_scale: 'first_team',
    potential_floor: 3,
    potential_ceiling: 4,
    ...fields,
  }
}

/** The file's rows, in order, validated as `decodeFile` would. */
export function fileRows(...raws: unknown[]): FileRow[] {
  return raws.map((r, index) => {
    const result = validateCanonicalRow(r, index)
    return result.ok
      ? { index, raw: r, row: result.value, rejections: [] }
      : { index, raw: r, row: null, rejections: result.rejections }
  })
}
