// The create form's warning that a typed name is already in the squad. A
// warning, never a refusal, since two players can share a name.
import { normaliseName } from '@thoross/fm-squad-planner-shared/import-format'
import { formatPositions } from '#lib/positions/notation.ts'
import type { PlayerWithPositions } from './squad.ts'

const listFormat = new Intl.ListFormat('en-GB')

/** `Alan Able (24, D (C))`: enough to tell whether it is the same person. */
function described({ player, positions }: PlayerWithPositions): string {
  const details = [player.age, formatPositions(positions)].filter(Boolean).join(', ')
  return details === '' ? player.name : `${player.name} (${details})`
}

/**
 * Who in `squad` already has `name`, matched as the import matches it (case,
 * accents and extra spaces aside), or the empty string when nobody does.
 */
export function namesakeWarning(squad: readonly PlayerWithPositions[], name: string): string {
  const key = normaliseName(name)
  const namesakes = squad.filter(({ player }) => normaliseName(player.name) === key)
  if (namesakes.length === 0) {
    return ''
  }
  const who = listFormat.format(namesakes.map(described))
  return `${who} ${namesakes.length === 1 ? 'is' : 'are'} already in the squad. You can still add another player with this name.`
}
