// The screen-local season picker (ADR 0009 §4): it starts on the active
// season, isn't in the URL or stored, and resets when the screen is left,
// because each screen makes its own.
import type { Season } from '@thoross/fm-squad-planner-shared'
import { activeSave } from '#lib/save/active-save.svelte.ts'

export class SeasonPicker {
  /** The picked season's id; `null` follows the active season. */
  picked: string | null = $state(null)

  readonly active: Season | null = $derived(activeSave.activeSeason)

  /** The club's seasons, newest first: the active season, then the ones before it.
      Read only while there is an active season: `season` doesn't look without one. */
  readonly seasons: Season[] = $derived(
    activeSave
      .current!.document.seasons.filter((s) => s.club_id === this.active!.club_id)
      .sort((a, b) => b.start_date.localeCompare(a.start_date)),
  )

  readonly options = $derived(this.seasons.map((s) => ({ key: s.id, label: s.label })))

  /** The season shown; `null` only while the club has no active season. */
  readonly season: Season | null = $derived(
    this.active && (this.seasons.find((s) => s.id === this.picked) ?? this.active),
  )

  readonly past = $derived(this.season !== null && this.season.id !== this.active!.id)
}
