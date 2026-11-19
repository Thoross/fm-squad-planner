// Advance Season (ADR 0004): one club's season rolls forward. Pure and
// client-only, over the in-memory save: it builds the batch, and the active
// save sends it. The batch creates the season, moves the club's pointer, ages
// the club's players and carries the Snapshot an undo needs. Transfer plans
// are never touched, and nobody is removed: a lapsed contract is only flagged.
import {
  ENTITY_SCHEMAS,
  type Batch,
  type BatchWrite,
  type Player,
  type SaveBundle,
  type Season,
  type WagePeriod,
} from '@thoross/fm-squad-planner-shared'
import { LIMITS, TOGGLES } from '#lib/registration/season-fields.ts'
import { updateOf } from './writes.ts'

/** The package's oldest age: a player already there is not aged. */
export const OLDEST_AGE = 50

/** A season's registration limits and toggles, as season settings edits them. */
export type SeasonRules = Pick<
  Season,
  (typeof LIMITS)[number]['field'] | (typeof TOGGLES)[number]['field']
>

const RULE_FIELDS = [...LIMITS.map((l) => l.field), ...TOGGLES.map((t) => t.field)]

/** The rules `season` holds. */
function rulesOf(season: Season): SeasonRules {
  return Object.fromEntries(RULE_FIELDS.map((field) => [field, season[field]])) as SeasonRules
}

/** What Advance Season asks for, every answer defaulting from the previous season. */
export interface AdvanceInput {
  readonly club_id: string
  readonly label: string
  readonly start_date: string
  readonly end_date: string
  readonly league_name: string | null
  readonly wage_budget: number | null
  readonly wage_budget_period: WagePeriod | null
  /** The registration limits and toggles: the league's rules may change with it. */
  readonly rules: SeasonRules
}

/** The ids and moment a batch is minted with; fresh ones by default. */
export interface Mint {
  readonly seasonId?: string
  readonly batchId?: string
  readonly now?: Date
}

/** The club's active season, or `null` for a club with none. */
export function activeSeasonOf(save: SaveBundle, clubId: string): Season | null {
  const club = save.clubs.find((c) => c.id === clubId)
  return save.seasons.find((s) => s.id === club?.active_season_id) ?? null
}

/**
 * The label after `label`: each year in it moves on by one, keeping its width
 * (`2026/27` → `2027/28`, `2027` → `2028`). A label with no year is kept.
 */
export function nextLabel(label: string): string {
  return label.replace(/\d{4}|(?<=\d{4}[/-])\d{2}\b/g, (year) =>
    String(Number(year) + 1)
      .padStart(year.length, '0')
      .slice(-year.length),
  )
}

/** Advance Season's answers before the user changes any: staying put is one confirmation. */
export function advanceDefaults(save: SaveBundle, clubId: string): AdvanceInput {
  const club = save.clubs.find((c) => c.id === clubId)!
  const previous = activeSeasonOf(save, clubId)
  if (previous === null) {
    const start_date = club.tenure_start
    const end_date = addDays(addYears(start_date, 1), -1)
    // The package's defaults, read from a season row it fills in.
    const blank = ENTITY_SCHEMAS.season.parse({
      id: clubId,
      club_id: clubId,
      label: '-',
      start_date,
      end_date,
    })
    return {
      club_id: clubId,
      label: '',
      start_date,
      end_date,
      league_name: club.league_name,
      wage_budget: null,
      wage_budget_period: null,
      rules: rulesOf(blank),
    }
  }
  // The same dates, whole years on: as many as the season is long, at least one.
  const days = (Date.parse(previous.end_date) - Date.parse(previous.start_date)) / 86_400_000
  const years = Math.max(1, Math.round(days / 365))
  return {
    club_id: clubId,
    label: nextLabel(previous.label),
    start_date: addYears(previous.start_date, years),
    end_date: addYears(previous.end_date, years),
    league_name: previous.league_name,
    wage_budget: previous.wage_budget,
    wage_budget_period: previous.wage_budget_period,
    rules: rulesOf(previous),
  }
}

/**
 * The Advance Season batch for `input.club_id`, the new season made from the
 * answers given. The save must be stored as it stands: every row it updates
 * needs its version.
 */
export function advanceSeason(save: SaveBundle, input: AdvanceInput, mint: Mint = {}): Batch {
  const seasonId = mint.seasonId ?? crypto.randomUUID()
  const club = save.clubs.find((c) => c.id === input.club_id)!
  const previous = activeSeasonOf(save, club.id)

  const season = ENTITY_SCHEMAS.season.parse({
    ...input.rules,
    id: seasonId,
    club_id: club.id,
    label: input.label,
    start_date: input.start_date,
    end_date: input.end_date,
    league_name: input.league_name,
    wage_budget: input.wage_budget,
    wage_budget_period: input.wage_budget_period,
  })

  const aged = save.players.filter(
    (p) => p.club_id === club.id && p.age !== null && p.age < OLDEST_AGE,
  )
  const writes: BatchWrite[] = [
    { op: 'create', entity: 'season', row: season },
    updateOf('club', club, { active_season_id: seasonId }),
    ...aged.map((p) => updateOf('player', p, { age: p.age! + 1 })),
  ]
  return {
    batch_id: mint.batchId ?? crypto.randomUUID(),
    writes,
    snapshot: {
      kind: 'advance_season',
      club_id: club.id,
      previous_season_id: previous?.id ?? null,
      created_season_id: seasonId,
      aged_player_ids: aged.map((p) => p.id),
      taken_at: (mint.now ?? new Date()).toISOString(),
    },
  }
}

/**
 * The club's players whose contract has lapsed by `startDate`, judged by
 * comparing dates (glossary: contract expiry). Flagged, never removed.
 */
export function lapsedContracts(save: SaveBundle, clubId: string, startDate: string): Player[] {
  return save.players.filter(
    (p) => p.club_id === clubId && p.contract_expiry !== null && p.contract_expiry < startDate,
  )
}

/** An ISO date `years` on; 29 February becomes the 28th in a year without one. */
function addYears(date: string, years: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const year = y + years
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate()
  return isoDate(new Date(Date.UTC(year, m - 1, Math.min(d, last))))
}

function addDays(date: string, days: number): string {
  return isoDate(new Date(Date.parse(date) + days * 86_400_000))
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10)
}
