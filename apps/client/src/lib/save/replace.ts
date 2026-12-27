// What a replace or a delete names as lost (ADR 0009 §10, ADR 0031 §3): the
// save, by its name, manager and clubs, and how much it holds.
import type { Save, SaveBundle, SaveSummary } from '@thoross/fm-squad-planner-shared'

const clubs = new Intl.ListFormat('en-GB', { type: 'conjunction' })

const count = (n: number, noun: string) => `${n === 0 ? 'no' : n} ${noun}${n === 1 ? '' : 's'}`

/** The save by its name and manager, said once when they match (ADR 0031 §3). */
const named = ({ name, manager_name }: Pick<Save, 'name' | 'manager_name'>) =>
  `${name === manager_name ? '' : `“${name}”, `}${manager_name}’s save`

export function whatWillBeLost(bundle: SaveBundle): string {
  const at = clubs.format(bundle.clubs.map((club) => club.name))
  const holds = `${count(bundle.players.length, 'player')} and ${count(bundle.formations.length, 'formation')}`
  return `${named(bundle.save)} at ${at}, with ${holds}`
}

/** The same save from its row, before it has loaded. */
export const summaryOf = (row: SaveSummary): string => {
  const at = row.club_name === null ? '' : ` at ${row.club_name}`
  const season = row.season_label === null ? '' : `, ${row.season_label}`
  return `${named(row)}${at}${season}`
}
