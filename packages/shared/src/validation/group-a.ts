/**
 * **Group A — one record is enough.**
 *
 * The rules you can apply with a single record in front of you: field shapes
 * and types, the closed vocabularies, stars in half steps, `ceiling >= floor`,
 * an ability never existing without its scale, a season carrying a label and
 * two real dates, a wage recording its period, and positions drawn from the
 * catalogue's slot codes, and a nationality drawn from its nations, and a
 * first-team current ability no higher than the player's potential, and a
 * playing-time category that fits the player's best position.
 *
 * Runs client-side in local mode and server-side on every write. The server
 * re-validates regardless of what the client checked: there is no fast path
 * and no trusted caller (client ADR 0001).
 */
import { z } from 'zod'
import { ENTITY_SCHEMAS, targetDisplay, type EntityName } from '../entities.js'
import {
  baseOf,
  isBasePosition,
  isNationCode,
  isGoalkeeperForPlayingTime,
  isSlotCode,
  playingTimeFits,
  playingTimeLabelOf,
  positionGroupOf,
} from '../catalogue/index.js'
import {
  rejection,
  rejectionsFromZodError,
  type Rejection,
  type RejectionContext,
  type ValidationResult,
} from '../rejection.js'

/** How a record of each entity labels itself in a rejection. */
const LABEL_FIELD: Partial<Record<EntityName, string>> = {
  save: 'manager_name',
  club: 'name',
  season: 'label',
  player: 'name',
  formation: 'name',
}

/** A raw record's string field, or `null` — the record has not been parsed yet. */
function textField(record: Record<string, unknown>, field: string): string | null {
  const value = record[field]
  return typeof value === 'string' ? value : null
}

function labelOf(entity: EntityName, record: unknown): string | null {
  if (typeof record !== 'object' || record === null) return null
  if (entity === 'transfer_plan_target') {
    // A target may be only a position, so it is labelled as it is displayed.
    const fields = record as Record<string, unknown>
    const target = {
      name: textField(fields, 'name'),
      position_group: textField(fields, 'position_group'),
      in_possession_role: textField(fields, 'in_possession_role'),
    }
    return target.name?.trim() || target.position_group?.trim() ? targetDisplay(target) : null
  }
  const field = LABEL_FIELD[entity]
  if (field === undefined) return null
  const value = (record as Record<string, unknown>)[field]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function idOf(record: unknown): string | null {
  if (typeof record !== 'object' || record === null) return null
  const value = (record as Record<string, unknown>)['id']
  return typeof value === 'string' ? value : null
}

/** Stars as a sentence shows them: `4★`, `3.5★`. */
const stars = (value: number) => `${value}★`

/**
 * **Current ability may not exceed potential** (client ADR 0016 §8): a player
 * whose current ability is above the top of their potential — the ceiling, or
 * the floor when the potential is fixed — is rejected, on the current-ability
 * path.
 *
 * **Only on the first-team scale.** Potential is always first-team stars, but a
 * youth current ability is rated against youth players, so the two cannot be
 * compared (client ADR 0014 §9).
 *
 * A Zod `refine` cannot carry its own rule code, which is why this is not
 * beside the schema's ceiling-above-floor check. It needs both fields, and an
 * update carries the whole row, so it always sees the stored value of the
 * field the update did not change — a lowered potential cannot slip under a
 * stored current ability.
 *
 * Exported for `./import-format`, like `catalogueRejections`.
 */
export function abilityRejections(
  record: Record<string, unknown>,
  context: RejectionContext,
): readonly Rejection[] {
  if (record['current_ability_scale'] !== 'first_team') return []
  const current = record['current_ability_stars']
  const floor = record['potential_floor']
  const ceiling = record['potential_ceiling'] ?? floor
  if (typeof current !== 'number' || typeof ceiling !== 'number') return []
  if (current <= ceiling) return []
  return [
    rejection(
      context,
      'ca_above_potential',
      `Current ability can't be higher than potential — ${stars(current)} against ${stars(ceiling)}.`,
      ['current_ability_stars'],
    ),
  ]
}

/**
 * **A playing-time category fits the player's position.** FM offers a
 * goalkeeper (best position `GK`) and an outfield player different lists, so
 * `cup_goalkeeper` on a centre-back, or `impact_sub` on a goalkeeper, is
 * refused. A player with no best position counts as outfield. Age is never
 * consulted, though FM gates the prospect categories by it.
 *
 * Like `abilityRejections`, it needs two fields, and an update carries the
 * whole row, so a write changing only one of them is judged against the
 * stored other: moving a Cup Goalkeeper's best position off `GK` is refused
 * until the same write changes `playing_time`. Reported on the playing-time
 * path, since that is the field the create form filters.
 *
 * `bestPositionKnown: false` is for an import row that omits `best_position`:
 * on an update the stored one is kept, so the row alone cannot judge, and the
 * merged player is checked when it is written.
 */
export function playingTimeRejections(
  record: Record<string, unknown>,
  context: RejectionContext,
  bestPositionKnown = true,
): readonly Rejection[] {
  const code = record['playing_time']
  if (typeof code !== 'string' || !bestPositionKnown) return []
  const best = record['best_position']
  const position = typeof best === 'string' ? best : null
  if (playingTimeFits(code, position)) return []
  const label = playingTimeLabelOf(code) ?? code
  const message = isGoalkeeperForPlayingTime(position)
    ? `${label} is an outfield player's playing time, and this player is a goalkeeper.`
    : position === null
      ? `${label} is a goalkeeper's playing time, and this player has no best position, so counts as outfield.`
      : `${label} is a goalkeeper's playing time, and this player's best position is ${position}.`
  return [rejection(context, 'playing_time_not_for_position', message, ['playing_time'])]
}

/**
 * The catalogue-backed Group A rules, which a Zod schema cannot express
 * because they consult reference data rather than the record alone.
 *
 * Exported for `./import-format`, whose canonical row is a player's fields and
 * must meet the same rules — not re-exported from the package root.
 */
export function catalogueRejections(
  entity: EntityName,
  record: Record<string, unknown>,
  context: RejectionContext,
): readonly Rejection[] {
  const found: Rejection[] = []

  if (entity === 'player') {
    // A best position is one of the 14 base positions, not any slot code
    // (client ADR 0015 §5). An import folds a side slot before it gets here.
    const best = record['best_position']
    if (typeof best === 'string' && !isSlotCode(best)) {
      found.push(
        rejection(context, 'slot_code_unknown', `${best} is not a position the game defines.`, [
          'best_position',
        ]),
      )
    } else if (typeof best === 'string' && !isBasePosition(best)) {
      found.push(
        rejection(
          context,
          'best_position_not_base',
          `A best position has no side — ${best} is ${baseOf(best)}.`,
          ['best_position'],
        ),
      )
    }
    const nation = record['nationality']
    if (typeof nation === 'string' && !isNationCode(nation)) {
      found.push(
        rejection(
          context,
          'nation_unknown',
          nation === 'GB'
            ? 'GB is not a nation in FM — use GB-ENG, GB-SCT, GB-WLS or GB-NIR.'
            : `${nation} is not a nation code the game defines.`,
          ['nationality'],
        ),
      )
    }
  }

  if (entity === 'player_position') {
    const code = record['slot_code']
    if (typeof code === 'string' && !isSlotCode(code)) {
      found.push(
        rejection(context, 'slot_code_unknown', `${code} is not a position the game defines.`, [
          'slot_code',
        ]),
      )
    }
  }

  if (entity === 'formation_position') {
    const code = record['slot_code']
    const group = record['position_group']
    if (typeof code === 'string' && !isSlotCode(code)) {
      found.push(
        rejection(context, 'slot_code_unknown', `${code} is not a position the game defines.`, [
          'slot_code',
        ]),
      )
    } else if (typeof code === 'string' && typeof group === 'string') {
      const actual = positionGroupOf(code)
      if (actual !== group) {
        found.push(
          rejection(
            context,
            'role_not_valid_for_position',
            `${code} belongs to ${actual}, not ${group}.`,
            ['position_group'],
          ),
        )
      }
    }
  }

  return found
}

/**
 * Validate one record of a known entity.
 *
 * Returns the parsed record — with the DDL's defaults applied — or the
 * rejections, one per failing field. Never throws on invalid data.
 */
export function validateRecord<E extends EntityName>(
  entity: E,
  record: unknown,
  index: number | null = null,
): ValidationResult<z.infer<(typeof ENTITY_SCHEMAS)[E]>> {
  const context: RejectionContext = {
    entity,
    id: idOf(record),
    label: labelOf(entity, record),
    index,
  }

  const parsed = ENTITY_SCHEMAS[entity].safeParse(record)
  if (!parsed.success) {
    return { ok: false, rejections: rejectionsFromZodError(parsed.error, context) }
  }

  const fields = parsed.data as Record<string, unknown>
  const extra = [
    ...(entity === 'player'
      ? [...abilityRejections(fields, context), ...playingTimeRejections(fields, context)]
      : []),
    ...catalogueRejections(entity, fields, context),
  ]
  if (extra.length > 0) return { ok: false, rejections: extra }

  return {
    ok: true,
    value: parsed.data as z.infer<(typeof ENTITY_SCHEMAS)[E]>,
    rejections: [],
  }
}

/**
 * Validate a collection, keeping the valid rows and listing the rejected ones.
 *
 * This is the shape import needs: a single transaction that let the database's
 * `not null` fire would abort and take every valid row with it, which is the
 * opposite of the decided behaviour (server ADR 0002). Rejection happens here,
 * **before** the write.
 */
export function validateRecords<E extends EntityName>(
  entity: E,
  records: readonly unknown[],
): {
  readonly accepted: ReadonlyArray<z.infer<(typeof ENTITY_SCHEMAS)[E]>>
  readonly rejections: readonly Rejection[]
} {
  const accepted: Array<z.infer<(typeof ENTITY_SCHEMAS)[E]>> = []
  const rejections: Rejection[] = []

  records.forEach((record, index) => {
    const result = validateRecord(entity, record, index)
    if (result.ok) accepted.push(result.value)
    else rejections.push(...result.rejections)
  })

  return { accepted, rejections }
}
