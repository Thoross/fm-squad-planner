// Save documents as a client sends them to POST /v1/saves, built through the
// shared package's own validator so every default is the package's, not ours.
// They match the client's storage fixtures (newSave, fullSave), so both halves
// exercise the same documents.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { validateSave, type SaveBundle } from '@thoross/fm-squad-planner-shared'

const parse = (input: unknown): SaveBundle => {
  const result = validateSave(input)
  if (!result.ok) {
    throw new Error(`fixture save is invalid: ${JSON.stringify(result.rejections)}`)
  }
  return result.value
}

const playerInput = (clubId: string, name: string) => ({
  id: randomUUID(),
  club_id: clubId,
  name,
  age: 24,
  current_ability_stars: 3,
  current_ability_scale: 'first_team',
  potential_floor: 3,
  potential_ceiling: 4,
})

// One club, its season and two players. No row carries a version.
export const newSave = (): SaveBundle => {
  const saveId = randomUUID()
  const clubId = randomUUID()
  const seasonId = randomUUID()
  return parse({
    save: {
      id: saveId,
      name: 'Test Save',
      manager_name: 'Test Manager',
      save_type: 'single_club',
      game_label: 'FM26',
      active_club_id: clubId,
    },
    clubs: [
      {
        id: clubId,
        save_id: saveId,
        name: 'Test United',
        tenure_start: '2026-07-01',
        active_season_id: seasonId,
      },
    ],
    seasons: [
      {
        id: seasonId,
        club_id: clubId,
        label: '2026/27',
        start_date: '2026-07-01',
        end_date: '2027-06-30',
      },
    ],
    players: [playerInput(clubId, 'Alan Able'), playerInput(clubId, 'Bob Baker')],
  })
}

const FULL_SAVE: string = readFileSync(new URL('./fullSave.json', import.meta.url), 'utf8')
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
// The columns the store sets, never the client.
export const SET_BY_THE_STORE = new Set(['version', 'created_at', 'updated_at'])

// A row in every collection: 23 versioned rows, from the save to a transfer
// target, and five player positions. It is the client's frozen v1 fixture with
// fresh ids and without the columns the store sets.
export const fullSave = (): SaveBundle => {
  let text = FULL_SAVE
  for (const old of new Set(text.match(UUID))) {
    text = text.replaceAll(old, randomUUID())
  }
  return parse(
    JSON.parse(text, (key, value: unknown) => (SET_BY_THE_STORE.has(key) ? undefined : value)),
  )
}
