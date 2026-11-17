// First-run setup (ADR 0009 §7): what `/new` asks for, its defaults, and the
// save, club and season it builds for one `createSave`.
import {
  SAVE_TYPES,
  validateSave,
  type GameLabel,
  type SaveBundle,
  type SaveType,
  type ValidationResult,
} from '@thoross/fm-squad-planner-shared'

export interface SeasonFields {
  season_label: string
  season_start: string
  season_end: string
}

export interface NewSaveFields extends SeasonFields {
  manager_name: string
  save_type: SaveType
  game_label: GameLabel
  club_name: string
  tenure_start: string
}

/** How setup names each save type. Keyed by the shared vocabulary, so a new type fails to compile here. */
export const SAVE_TYPE_LABELS: Record<SaveType, string> = {
  single_club: 'Single club',
  journeyman: 'Journeyman',
}

/** What each save type means, shown under its label in setup. */
export const SAVE_TYPE_HINTS: Record<SaveType, string> = {
  single_club: 'One club for the whole save. Club switching stays hidden.',
  journeyman: 'You will move between clubs. Each keeps its own squad and transfer plans.',
}

/** Each save type as setup and save settings offer it: keyed by type, for the one select. */
export const SAVE_TYPE_CHOICES = SAVE_TYPES.map((type) => ({
  key: type,
  label: SAVE_TYPE_LABELS[type],
  hint: SAVE_TYPE_HINTS[type],
}))

/**
 * An English-style season for the game's first year: FM26 opens in 2025/26,
 * running 1 July to 30 June.
 */
export function defaultSeason(game: GameLabel): SeasonFields {
  const end = 2000 + Number(game.slice(2))
  const start = end - 1
  return {
    season_label: `${start}/${String(end).slice(2)}`,
    season_start: `${start}-07-01`,
    season_end: `${end}-06-30`,
  }
}

export function defaultFields(): NewSaveFields {
  const season = defaultSeason('FM26')
  return {
    manager_name: '',
    save_type: 'single_club',
    game_label: 'FM26',
    club_name: '',
    ...season,
    tenure_start: season.season_start,
  }
}

/**
 * The save, its first club and its first season, with the pointers set.
 * Validated by the shared package, so the form shows its messages. The league,
 * limits and wage budget are left for season settings.
 */
export function buildNewSave(
  fields: NewSaveFields,
  mint: () => string = () => crypto.randomUUID(),
): ValidationResult<SaveBundle> {
  const saveId = mint()
  const clubId = mint()
  const seasonId = mint()
  return validateSave({
    save: {
      id: saveId,
      manager_name: fields.manager_name.trim(),
      save_type: fields.save_type,
      game_label: fields.game_label,
      active_club_id: clubId,
    },
    clubs: [
      {
        id: clubId,
        save_id: saveId,
        name: fields.club_name.trim(),
        tenure_start: fields.tenure_start,
        active_season_id: seasonId,
      },
    ],
    seasons: [
      {
        id: seasonId,
        club_id: clubId,
        label: fields.season_label.trim(),
        start_date: fields.season_start,
        end_date: fields.season_end,
      },
    ],
  })
}
