// First-run setup (ADR 0009 §7): what `/new` asks for, its defaults, and the
// save, club and season it builds for one `createSave`. A squad built by hand
// gets its preset formation in the same write (ADR 0019 §6).
import {
  SAVE_TYPES,
  validateSave,
  type GameLabel,
  type SaveBundle,
  type SaveType,
  type ValidationResult,
} from '@thoross/fm-squad-planner-shared'
import { PRESETS } from '#lib/formations/presets.ts'
import { positionsFor } from '#lib/formations/shape.ts'

export interface SeasonFields {
  season_label: string
  season_start: string
  season_end: string
}

/** How the squad will start (ADR 0019 §6): imported from FM, or built by hand. */
export type SquadStart = 'import' | 'by_hand'

/** The Formation field's choice that is no preset: the grid dialog, on the depth chart. */
export const CUSTOM_FORMATION = 'custom'

/** The squad-start question's two answers, keyed for the choice cards. */
export const SQUAD_START_CHOICES: readonly { key: SquadStart; label: string; hint: string }[] = [
  {
    key: 'import',
    label: 'Import from FM',
    hint: 'Bring your squad in from Football Manager. Its formation comes with it.',
  },
  {
    key: 'by_hand',
    label: 'Build it by hand',
    hint: 'Pick a formation now and add players yourself.',
  },
]

/** The Formation field's options: the ten presets, then *Custom…*. */
export const FORMATION_OPTIONS = [
  ...PRESETS.map((preset) => ({ key: preset.name, label: preset.name })),
  { key: CUSTOM_FORMATION, label: 'Custom…' },
]

export interface NewSaveFields extends SeasonFields {
  manager_name: string
  save_name: string
  save_type: SaveType
  game_label: GameLabel
  club_name: string
  tenure_start: string
  squad_start: SquadStart
  /** A preset's name, or `CUSTOM_FORMATION`. Only read when building by hand. */
  formation: string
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
    save_name: '',
    save_type: 'single_club',
    game_label: 'FM26',
    club_name: '',
    ...season,
    tenure_start: season.season_start,
    squad_start: 'import',
    formation: PRESETS[0].name,
  }
}

/**
 * The save, its first club and its first season, with the pointers set, and
 * for a squad built by hand from a preset, that formation, made active.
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
  const preset =
    fields.squad_start === 'by_hand' ? PRESETS.find((p) => p.name === fields.formation) : undefined
  const formation =
    preset === undefined ? null : { id: mint(), club_id: clubId, name: preset.name, sort_order: 0 }
  return validateSave({
    save: {
      id: saveId,
      name: fields.save_name.trim(),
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
        active_formation_id: formation?.id ?? null,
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
    formations: formation === null ? [] : [formation],
    formation_positions: formation === null ? [] : positionsFor(formation.id, preset!.slots, mint),
  })
}
