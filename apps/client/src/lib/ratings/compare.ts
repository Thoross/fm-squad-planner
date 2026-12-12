// Comparing current ability (ADR 0012 §2). This module is the only place that
// does: a youth star is rated against youth players, so a first-team and a
// youth rating have no difference to read. No component reads the scale to
// judge one rating against another.
import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'

/** A current ability as a player stores it. */
export interface RatedCurrentAbility {
  readonly current_ability_stars: number
  readonly current_ability_scale: CurrentAbilityScale
}

export type CurrentAbilityComparison =
  | { readonly comparable: true; readonly difference: number }
  | { readonly comparable: false }

/**
 * `a` less `b` in stars, when both are on one scale. A caller can't get a
 * number without first handling the cross-scale case.
 */
export function compareCurrentAbility(
  a: RatedCurrentAbility,
  b: RatedCurrentAbility,
): CurrentAbilityComparison {
  if (a.current_ability_scale !== b.current_ability_scale) {
    return { comparable: false }
  }
  return { comparable: true, difference: a.current_ability_stars - b.current_ability_stars }
}

/**
 * Whether two current abilities are the same, stars and scale together: `2★
 * youth` and `2★ first-team` differ (ADR 0014 §9).
 */
export function sameCurrentAbility(a: RatedCurrentAbility, b: RatedCurrentAbility): boolean {
  const compared = compareCurrentAbility(a, b)
  return compared.comparable && compared.difference === 0
}

const SCALE_ORDER: Record<CurrentAbilityScale, number> = { first_team: 0, youth: 1 }

/**
 * A sort comparator: first-team above youth, never interleaved, and the
 * strongest first within each scale.
 */
export function byCurrentAbility(a: RatedCurrentAbility, b: RatedCurrentAbility): number {
  const compared = compareCurrentAbility(b, a)
  return compared.comparable
    ? compared.difference
    : SCALE_ORDER[a.current_ability_scale] - SCALE_ORDER[b.current_ability_scale]
}
