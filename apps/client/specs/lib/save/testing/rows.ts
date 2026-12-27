import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
import { id } from '#specs/fixtures/utils.ts'

/** A row of `listSaves`: Sam Okafor's save at Norwich. */
export const row = (over: Partial<SaveSummary> = {}): SaveSummary => ({
  id: id(),
  name: 'Road to Europe',
  manager_name: 'Sam Okafor',
  save_type: 'journeyman',
  game_label: 'FM26',
  edited_at: '2026-12-01T12:00:00.000Z',
  club_name: 'Norwich',
  season_label: '2027/28',
  is_active: false,
  ...over,
})
