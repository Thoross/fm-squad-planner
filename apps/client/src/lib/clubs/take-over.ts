// Taking over a new club (ADR 0009 §§5, 6, ADR 0019 §6): the take-over as
// the edits it makes, which the active save sends as one batch, and the
// banner a club left behind shows. Plain `.ts`, so the dialog and the header
// only render these.
import { ENTITY_SCHEMAS, type Club, type SaveBundle } from '@thoross/fm-squad-planner-shared'
import { bare } from '#lib/formations/edits.ts'
import { PRESETS } from '#lib/formations/presets.ts'
import { positionsFor } from '#lib/formations/shape.ts'
import { defaultSeason, type SeasonFields, type SquadStart } from '#lib/save/new-save.ts'
import type { Edit } from '#lib/save/write-queue.ts'

/** What *Take over a new club* asks for. */
export interface TakeOverFields extends SeasonFields {
  club_name: string
  /** Blank for none. */
  league_name: string
  tenure_start: string
  /** The day the tenure ends at every club still in post. */
  left_on: string
  squad_start: SquadStart
  /** A preset's name, or `CUSTOM_FORMATION`. Only read when building by hand. */
  formation: string
}

export type TakeOverResult =
  | { readonly ok: true; readonly edits: Edit[] }
  | { readonly ok: false; readonly problems: readonly string[] }

/**
 * The form before the user changes it. The season is the active club's, since
 * a manager most often moves mid-season and seasons at two clubs may overlap.
 * The tenure starts with the season, and the old one ends that day. The
 * league starts blank: a new club seldom plays in the old one's.
 */
export function takeOverDefaults(save: SaveBundle): TakeOverFields {
  const club = save.clubs.find((c) => c.id === save.save.active_club_id)
  const season = save.seasons.find((s) => s.id === club?.active_season_id)
  const fields: SeasonFields =
    season === undefined
      ? defaultSeason(save.save.game_label)
      : { season_label: season.label, season_start: season.start_date, season_end: season.end_date }
  return {
    club_name: '',
    league_name: '',
    ...fields,
    tenure_start: fields.season_start,
    left_on: fields.season_start,
    squad_start: 'import',
    formation: PRESETS[0].name,
  }
}

/**
 * The take-over batch: the club and its first season, for a squad built by
 * hand its preset formation, the tenure ended at every club still in post,
 * and the save pointed at the new club. A single-club save becomes journeyman
 * in the same batch. The save-wide rules are the queue's to check.
 */
export function takeOver(
  save: SaveBundle,
  fields: TakeOverFields,
  mint: () => string = () => crypto.randomUUID(),
): TakeOverResult {
  const name = fields.club_name.trim()
  if (name === '') {
    return { ok: false, problems: ['Name the club you are taking over.'] }
  }
  const league = fields.league_name.trim() === '' ? null : fields.league_name.trim()
  const clubId = mint()
  const seasonId = mint()
  const preset =
    fields.squad_start === 'by_hand' ? PRESETS.find((p) => p.name === fields.formation) : undefined
  const formationId = preset === undefined ? null : mint()

  const season = {
    // The package's defaults, read from a row it fills in. The label is
    // set after, so a blank one reaches the queue's rules rather than throwing.
    ...ENTITY_SCHEMAS.season.parse({
      id: seasonId,
      club_id: clubId,
      label: '-',
      start_date: fields.season_start,
      end_date: fields.season_end,
    }),
    label: fields.season_label.trim(),
    league_name: league,
  }
  const club = ENTITY_SCHEMAS.club.parse({
    id: clubId,
    save_id: save.save.id,
    name,
    league_name: league,
    tenure_start: fields.tenure_start,
    active_season_id: seasonId,
    active_formation_id: formationId,
  })
  const formation: Edit[] =
    formationId === null
      ? []
      : [
          {
            op: 'create',
            entity: 'formation',
            row: { id: formationId, club_id: clubId, name: preset!.name, sort_order: 0 },
          },
          ...positionsFor(formationId, preset!.slots, mint).map((row): Edit => ({
            op: 'create',
            entity: 'formation_position',
            row,
          })),
        ]
  const tenureEnds = clubsInPost(save).map((c): Edit => ({
    op: 'update',
    entity: 'club',
    row: { ...bare(c), tenure_end: fields.left_on },
  }))

  return {
    ok: true,
    edits: [
      { op: 'create', entity: 'club', row: club },
      { op: 'create', entity: 'season', row: season },
      ...formation,
      ...tenureEnds,
      {
        op: 'update',
        entity: 'save',
        row: { ...bare(save.save), save_type: 'journeyman', active_club_id: clubId },
      },
    ],
  }
}

/** The clubs whose tenure is still open: the ones a take-over leaves. */
export const clubsInPost = (save: SaveBundle): Club[] =>
  save.clubs.filter((c) => c.tenure_end === null)

const day = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' })

/** The past club's banner (ADR 0009 §5), or `null` while the manager is in post. */
export function leftText(club: Club | null): string | null {
  if (club === null || club.tenure_end === null) {
    return null
  }
  return `You left ${club.name} on ${day.format(new Date(club.tenure_end))}`
}
