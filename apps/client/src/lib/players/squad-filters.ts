// The squad screen's filters: each group narrows the list, and picks within a
// group widen it. Pure; the page supplies what a player's tags and depth slots
// are, since those come from the registration counter and the save.
import type { Availability, CurrentAbilityScale, Ownership } from '@thoross/fm-squad-planner-shared'
import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
import { currentAbilityText, potentialAbilityText } from '@thoross/fm-squad-planner-design-system'
import { formatPositions } from '#lib/positions/notation.ts'
import type { TagKind } from '#lib/registration/tags.ts'
import type { SquadMember } from './squad.ts'

export type RegistrationPick = 'foreign' | 'exempt' | 'unknown'
export type DepthPick = 'unassigned' | 'expiring'

export interface SquadFilters {
  positions: SlotCode[]
  /** At least `stars` on `scale`; `null` stars is no filter. */
  currentAbility: { stars: number | null; scale: CurrentAbilityScale }
  /** At least `floor` and at least `ceiling`; `null` floor is no filter. */
  potential: { floor: number | null; ceiling: number | null }
  availability: Availability[]
  registration: RegistrationPick[]
  ownership: Ownership[]
  depth: DepthPick[]
}

export type FilterGroup = keyof SquadFilters

/** What a filter needs to know beyond the player row. */
export interface FilterContext {
  /** The player's registration tag kinds; none without a season. */
  tagKinds(member: SquadMember): readonly TagKind[]
  /** Whether the player has no slot in the active formation. */
  unassigned(member: SquadMember): boolean
  /** The active season's last day, or `null` with no season. */
  seasonEnd: string | null
  seasonLabel: string | null
  formationName: string | null
}

export const noFilters = (): SquadFilters => ({
  positions: [],
  currentAbility: { stars: null, scale: 'first_team' },
  potential: { floor: null, ceiling: null },
  availability: [],
  registration: [],
  ownership: [],
  depth: [],
})

export const AVAILABILITY_LABELS: Readonly<Record<Availability, string>> = {
  available: 'Available',
  injured: 'Injured',
  long_term_absent: 'Long-term absent',
}

export const REGISTRATION_LABELS: Readonly<Record<RegistrationPick, string>> = {
  foreign: 'Foreign (F)',
  exempt: 'Exempt (U21, Yth…)',
  unknown: 'Unknown (F?, age?)',
}

export const OWNERSHIP_LABELS: Readonly<Record<Ownership, string>> = {
  owned: 'Owned',
  on_loan: 'On loan',
  loaned_out: 'Loaned out',
}

export function depthLabel(pick: DepthPick, context: FilterContext): string {
  return pick === 'unassigned'
    ? `Unassigned in ${context.formationName}`
    : `Contract ends ${context.seasonLabel ?? 'this season'}`
}

const REGISTRATION_KINDS: Readonly<Record<RegistrationPick, readonly TagKind[]>> = {
  foreign: ['foreign'],
  exempt: ['exempt'],
  unknown: ['foreign_unknown', 'age_unknown'],
}

/** An empty group lets everyone through; otherwise any pick will do. */
const anyOf = <T>(picks: readonly T[], test: (pick: T) => boolean): boolean =>
  picks.length === 0 || picks.some(test)

export function matches(
  filters: SquadFilters,
  member: SquadMember,
  context: FilterContext,
): boolean {
  const { player } = member
  const { stars, scale } = filters.currentAbility
  const { floor, ceiling } = filters.potential
  const kinds = filters.registration.length > 0 ? context.tagKinds(member) : []
  return (
    anyOf(filters.positions, (code) => member.positions.includes(code)) &&
    (stars === null ||
      (player.current_ability_scale === scale && player.current_ability_stars >= stars)) &&
    (floor === null ||
      (player.potential_floor >= floor && player.potential_ceiling >= (ceiling ?? floor))) &&
    anyOf(filters.availability, (pick) => player.availability === pick) &&
    anyOf(filters.registration, (pick) =>
      REGISTRATION_KINDS[pick].some((k) => kinds.includes(k)),
    ) &&
    anyOf(filters.ownership, (pick) => player.ownership === pick) &&
    anyOf(filters.depth, (pick) =>
      pick === 'unassigned'
        ? context.unassigned(member)
        : player.contract_expiry !== null &&
          context.seasonEnd !== null &&
          player.contract_expiry <= context.seasonEnd,
    )
  )
}

export interface ActiveFilter {
  readonly group: FilterGroup
  readonly label: string
  /** What a player matching the group is, to follow "Nobody … is". */
  readonly phrase: string
}

const AVAILABILITY_PHRASES: Readonly<Record<Availability, string>> = {
  available: 'available',
  injured: 'injured',
  long_term_absent: 'long-term absent',
}

const REGISTRATION_PHRASES: Readonly<Record<RegistrationPick, string>> = {
  foreign: 'foreign',
  exempt: 'exempt',
  unknown: 'of unknown registration',
}

const OWNERSHIP_PHRASES: Readonly<Record<Ownership, string>> = {
  owned: 'owned',
  on_loan: 'on loan',
  loaned_out: 'loaned out',
}

const depthPhrase = (pick: DepthPick, context: FilterContext): string =>
  pick === 'unassigned'
    ? `unassigned in ${context.formationName}`
    : `on a contract ending ${context.seasonLabel ?? 'this season'}`

/** One chip per group in use, in the panel's order. */
export function activeFilters(filters: SquadFilters, context: FilterContext): ActiveFilter[] {
  const { stars, scale } = filters.currentAbility
  const { floor, ceiling } = filters.potential
  const picked = (
    group: FilterGroup,
    name: string,
    labels: string[],
    phrases: string[] = labels,
  ): ActiveFilter[] =>
    labels.length > 0
      ? [{ group, label: `${name}: ${labels.join(', ')}`, phrase: phrases.join(' or ') }]
      : []
  return [
    ...picked(
      'positions',
      'Position',
      filters.positions.length > 0 ? [formatPositions(filters.positions)] : [],
      filters.positions.length > 0 ? [`playing ${formatPositions(filters.positions)}`] : [],
    ),
    ...picked(
      'currentAbility',
      'Current ability',
      stars === null ? [] : [`${currentAbilityText(stars, scale)} or more`],
      stars === null ? [] : [`rated ${currentAbilityText(stars, scale)} or more`],
    ),
    ...picked(
      'potential',
      'Potential',
      floor === null ? [] : [`${potentialAbilityText(floor, ceiling ?? floor)} or more`],
      floor === null
        ? []
        : [`with potential ${potentialAbilityText(floor, ceiling ?? floor)} or more`],
    ),
    ...picked(
      'availability',
      'Availability',
      filters.availability.map((p) => AVAILABILITY_LABELS[p]),
      filters.availability.map((p) => AVAILABILITY_PHRASES[p]),
    ),
    ...picked(
      'registration',
      'Registration',
      // The chip names the pick without the panel's tag hint: "Foreign", not "Foreign (F)".
      filters.registration.map((p) => REGISTRATION_LABELS[p].replace(/ \(.*\)$/, '')),
      filters.registration.map((p) => REGISTRATION_PHRASES[p]),
    ),
    ...picked(
      'ownership',
      'Ownership',
      filters.ownership.map((p) => OWNERSHIP_LABELS[p]),
      filters.ownership.map((p) => OWNERSHIP_PHRASES[p]),
    ),
    ...picked(
      'depth',
      'Depth & contract',
      filters.depth.map((p) => depthLabel(p, context)),
      filters.depth.map((p) => depthPhrase(p, context)),
    ),
  ]
}

export function withoutGroup(filters: SquadFilters, group: FilterGroup): SquadFilters {
  return { ...filters, [group]: noFilters()[group] }
}

/** Why the list is empty: "Nobody in the squad is foreign and injured. …" */
export function nobodyMatches(
  where: string,
  active: readonly ActiveFilter[],
  query: string,
): string {
  const what = [
    ...active.map((a) => a.phrase),
    ...(query.trim() ? [`named “${query.trim()}”`] : []),
  ]
  const list = what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0]
  return `Nobody in ${where} is ${list}. Remove a filter, or clear them all.`
}
