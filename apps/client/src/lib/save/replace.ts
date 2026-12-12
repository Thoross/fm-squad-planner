// What local mode's replace confirm names as lost (ADR 0009 §10): the save,
// by its manager and clubs, and how much it holds.
import type { SaveBundle } from '@thoross/fm-squad-planner-shared'

const clubs = new Intl.ListFormat('en-GB', { type: 'conjunction' })

const count = (n: number, noun: string) => `${n === 0 ? 'no' : n} ${noun}${n === 1 ? '' : 's'}`

export function whatWillBeLost(bundle: SaveBundle): string {
  const at = clubs.format(bundle.clubs.map((club) => club.name))
  const holds = `${count(bundle.players.length, 'player')} and ${count(bundle.formations.length, 'formation')}`
  return `${bundle.save.manager_name}’s save at ${at}, with ${holds}`
}
