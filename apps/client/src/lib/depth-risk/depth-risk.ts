// Depth risk (ADR 0012): the design note's fixed rules, run over one
// formation's slice. Pure, with no Svelte and no storage, so the depth chart
// can analyse the tab it shows and `activeSave` the active formation. A
// finding carries ids, never copy: components word it.
import type {
  DepthSlot,
  FormationPosition,
  Player,
  SaveBundle,
} from '@thoross/fm-squad-planner-shared'
import { positionsOf } from '#lib/formations/edits.ts'
import { byCurrentAbility, compareCurrentAbility } from '#lib/ratings/compare.ts'

/** A first choice this old or older has no successor unless one is behind them. */
export const AGEING_FROM = 30
/** The same, for the `Goalkeeper` group. */
export const AGEING_FROM_GOALKEEPER = 33
/** A player this young or younger is a successor. */
export const SUCCESSOR_UP_TO = 26
/** A first choice this many stars above the best backup is a drop-off. */
export const DROP_OFF_STARS = 1.5

/** What depth risk reads of one formation (ADR 0012 §1). */
export interface FormationSlice {
  readonly positions: readonly FormationPosition[]
  readonly depth_slots: readonly DepthSlot[]
  /** The formation's club's players. */
  readonly players: readonly Player[]
}

type Variant =
  | { readonly severity: 'critical'; readonly kind: 'no_players' }
  | { readonly severity: 'critical'; readonly kind: 'all_loaned_out' }
  | {
      readonly severity: 'warning'
      readonly kind: 'no_backup'
      readonly player_id: string
      readonly loaned_out_count: number
    }
  | {
      readonly severity: 'warning'
      readonly kind: 'first_choice_unavailable'
      readonly player_id: string
      readonly reason: 'loaned_out' | 'injured' | 'long_term_absent'
    }
  | {
      readonly severity: 'warning'
      readonly kind: 'no_successor'
      readonly player_id: string
      readonly age: number
      readonly threshold: number
    }
  | {
      readonly severity: 'warning'
      readonly kind: 'ability_drop_off'
      readonly player_id: string
      readonly backup_id: string
      readonly difference: number
    }
  | {
      readonly severity: 'note'
      readonly kind: 'backup_not_comparable'
      readonly player_id: string
      readonly backup_id: string
    }

/** One finding for one formation position (ADR 0012 §7). */
export type Finding = Variant & {
  /** `${formation_position_id}:${kind}`, unique in a formation's findings. */
  readonly key: string
  readonly formation_position_id: string
}

export type FindingKind = Finding['kind']
export type Severity = Finding['severity']

/** The slice of `formationId`: its positions in order, their slots and its club's players. */
export function formationSlice(save: SaveBundle, formationId: string): FormationSlice {
  const clubId = save.formations.find((f) => f.id === formationId)!.club_id
  const positions = positionsOf(save, formationId)
  const ids = new Set(positions.map((p) => p.id))
  return {
    positions,
    depth_slots: save.depth_slots.filter((s) => ids.has(s.formation_position_id)),
    players: save.players.filter((p) => p.club_id === clubId),
  }
}

const SEVERITY_ORDER: Record<Severity, number> = { critical: 0, warning: 1, note: 2 }

/**
 * Every finding in the formation, ordered by the positions' `sort_order` and
 * then by severity. Within a severity, the rules keep the design note's order.
 */
export function depthRisk(slice: FormationSlice): Finding[] {
  const players = new Map(slice.players.map((p) => [p.id, p]))
  return [...slice.positions]
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((position) => {
      const assigned = slice.depth_slots
        .filter((s) => s.formation_position_id === position.id)
        .sort((a, b) => a.rank - b.rank)
        .map((s) => players.get(s.player_id)!)
      return positionFindings(position, assigned)
        .map((variant) => ({
          ...variant,
          key: `${position.id}:${variant.kind}`,
          formation_position_id: position.id,
        }))
        .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
    })
}

const loanedOut = (p: Player) => p.ownership === 'loaned_out'

/** One position's findings, its players in rank order (ADR 0012 §§3–5). */
function positionFindings(position: FormationPosition, assigned: readonly Player[]): Variant[] {
  if (assigned.length === 0) {
    return [{ severity: 'critical', kind: 'no_players' }]
  }
  const cover = assigned.filter((p) => !loanedOut(p))
  if (cover.length === 0) {
    return [{ severity: 'critical', kind: 'all_loaned_out' }]
  }
  const [first, ...behind] = assigned
  const found: Variant[] = []

  if (cover.length === 1) {
    found.push({
      severity: 'warning',
      kind: 'no_backup',
      player_id: cover[0].id,
      loaned_out_count: assigned.length - 1,
    })
  }

  // Loaned out wins over an injury: the player isn't here to be injured.
  const reason = loanedOut(first) ? 'loaned_out' : first.availability
  if (reason !== 'available') {
    found.push({
      severity: 'warning',
      kind: 'first_choice_unavailable',
      player_id: first.id,
      reason,
    })
  }

  // Succession counts loaned-out youngsters, and never an unknown age.
  const threshold = position.position_group === 'Goalkeeper' ? AGEING_FROM_GOALKEEPER : AGEING_FROM
  const successor = behind.some((p) => p.age !== null && p.age <= SUCCESSOR_UP_TO)
  if (first.age !== null && first.age >= threshold && !successor) {
    found.push({
      severity: 'warning',
      kind: 'no_successor',
      player_id: first.id,
      age: first.age,
      threshold,
    })
  }

  // A loaned-out first choice is covered by the warning above.
  const best = behind.filter((p) => !loanedOut(p)).sort(byCurrentAbility)[0]
  if (!loanedOut(first) && best !== undefined) {
    const compared = compareCurrentAbility(first, best)
    if (compared.comparable) {
      if (compared.difference >= DROP_OFF_STARS) {
        found.push({
          severity: 'warning',
          kind: 'ability_drop_off',
          player_id: first.id,
          backup_id: best.id,
          difference: compared.difference,
        })
      }
    } else if (first.current_ability_scale === 'first_team') {
      // A first-team backup behind a youth first choice is no risk.
      found.push({
        severity: 'note',
        kind: 'backup_not_comparable',
        player_id: first.id,
        backup_id: best.id,
      })
    }
  }
  return found
}

/** Findings keyed by formation position, in the order they came. */
export function groupByPosition(findings: readonly Finding[]): Map<string, Finding[]> {
  const grouped = new Map<string, Finding[]>()
  for (const finding of findings) {
    const group = grouped.get(finding.formation_position_id)
    if (group === undefined) {
      grouped.set(finding.formation_position_id, [finding])
    } else {
      group.push(finding)
    }
  }
  return grouped
}
