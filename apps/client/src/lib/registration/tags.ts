// A player's registration tags (ADR 0024 §3): short text wherever the player
// is listed, each with its full meaning for its accessible name and tooltip.
// Pure, read off the registration counter's result.
import type { Player, SaveBundle } from '@thoross/fm-squad-planner-shared'
import type { TagTone } from '@thoross/fm-squad-planner-design-system'
import type { ExemptReason, Registration } from './registration.ts'
import { exemptionText } from './season-fields.ts'

export type TagKind =
  | 'injured'
  | 'absent'
  | 'on_loan'
  | 'loaned_out'
  | 'exempt'
  | 'foreign'
  | 'foreign_unknown'
  | 'age_unknown'

/**
 * Each kind's colour, by what it means: can't play is error, whose they are
 * is info, exempt is success, foreign is attention, and unknown is dashed
 * (the Tag draws any `?` that way).
 */
export const TAG_TONE: Readonly<Record<TagKind, TagTone>> = {
  injured: 'error',
  absent: 'error',
  on_loan: 'info',
  loaned_out: 'info',
  exempt: 'success',
  foreign: 'attention',
  foreign_unknown: 'neutral',
  age_unknown: 'neutral',
}

export interface Tag {
  readonly kind: TagKind
  readonly text: string
  readonly meaning: string
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

const SHORT: Record<ExemptReason, string> = {
  u21: 'U21',
  u18: 'U18',
  youth_contract: 'Yth',
  amateur_contract: 'Am',
  loaned_out: 'Out',
}

/**
 * Whether `player` can play and whose they are, ahead of the registration tags
 * since a card shows only the first two. A loaned-out player exempt for it
 * already reads `Out`, so gets no second tag.
 */
function statusTags(player: Player, exempt: readonly ExemptReason[]): Tag[] {
  const tags: Tag[] = []
  const note = player.availability_note === null ? '' : `: ${player.availability_note}`
  if (player.availability === 'injured') {
    tags.push({ kind: 'injured', text: 'Injured', meaning: `Injured${note}` })
  } else if (player.availability === 'long_term_absent') {
    tags.push({ kind: 'absent', text: 'Absent', meaning: `Long-term absent${note}` })
  }
  if (player.ownership === 'on_loan') {
    tags.push({ kind: 'on_loan', text: 'On loan', meaning: 'On loan from another club' })
  } else if (player.ownership === 'loaned_out' && !exempt.includes('loaned_out')) {
    tags.push({ kind: 'loaned_out', text: 'Loaned out', meaning: 'Loaned out to another club' })
  }
  return tags
}

/**
 * `player`'s tags under `counted`: whether they can play and whose they are,
 * then registration. An exempt player has one registration tag joining every
 * reason, and no `F`, because they take no foreign place.
 */
export function playerTags(counted: Registration, player: Player): Tag[] {
  const exemption = counted.exempt.find((e) => e.player_id === player.id)
  const tags = statusTags(player, exemption?.reasons ?? [])
  if (exemption) {
    return [
      ...tags,
      {
        kind: 'exempt',
        text: exemption.reasons.map((reason) => SHORT[reason]).join(' · '),
        meaning: `Exempt: ${lowerFirst(exemptionText(exemption.reasons))}`,
      },
    ]
  }
  if (player.counts_as_foreign === true) {
    tags.push({ kind: 'foreign', text: 'F', meaning: 'Registered and counts as foreign' })
  } else if (player.counts_as_foreign === null) {
    tags.push({
      kind: 'foreign_unknown',
      text: 'F?',
      meaning: 'Registered, and foreign status is unknown',
    })
  }
  if (counted.unknown_age_counted.includes(player.id)) {
    tags.push({ kind: 'age_unknown', text: 'age?', meaning: 'Counted because the age is unknown' })
  }
  return tags
}

/**
 * `name` with the tags' meanings after it, for a row whose own accessible name
 * replaces its contents' (a chart slot, a squad-list option).
 */
export function withTags(name: string, tags: readonly Tag[]): string {
  return [name, ...tags.map((tag) => lowerFirst(tag.meaning))].join(', ')
}

/**
 * A lookup of each of `save`'s players' tags by id, for a list that shows
 * them; every player has none without a registration to read.
 */
export function tagsFor(
  save: SaveBundle,
  counted: Registration | null,
): (playerId: string) => Tag[] {
  if (counted === null) {
    return () => []
  }
  const players = new Map(save.players.map((p) => [p.id, p]))
  return (playerId) => playerTags(counted, players.get(playerId)!)
}
