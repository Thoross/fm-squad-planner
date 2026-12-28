<!-- The create form as a caller holds it: the draft bound and written out, the
     saves and backs counted, and an Escape that gets past the form counted as
     a dialog would see it. -->
<script lang="ts" module>
  import type { Player } from '@thoross/fm-squad-planner-shared'
  import type { SlotCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'

  export interface FormEvents {
    saved: { player: Player; positions: SlotCode[]; another: boolean }[]
    backs: number
    escapesPast: number
    /** What the next save returns. */
    result: EditResult
  }
</script>

<script lang="ts">
  import CreatePlayerForm from '#lib/players/CreatePlayerForm.svelte'
  import type { Entry, PlayerDraft, Prefill } from '#lib/players/draft.ts'
  import type { PlayerWithPositions } from '#lib/players/squad.ts'

  let {
    events,
    entry = 'add',
    name = 'Marc Guéhi',
    kept = null,
    player,
    prefill,
    currency = 'GBP',
    width,
    squad = [],
  }: {
    events: FormEvents
    entry?: Entry
    name?: string
    kept?: PlayerDraft | null
    /** The stored player, for the edit entry. */
    player?: PlayerWithPositions
    /** The whole prefill, in place of `name`: a target's, for the sign entry. */
    prefill?: Prefill
    currency?: string
    /** The host's width in px, as a dialog would give the form; the page's by default. */
    width?: number
    squad?: readonly PlayerWithPositions[]
  } = $props()

  // svelte-ignore state_referenced_locally
  let draft = $state(kept)
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  style:width={width === undefined ? undefined : `${width}px`}
  onkeydown={(event) => event.key === 'Escape' && events.escapesPast++}
>
  <button type="button">Search</button>
  <CreatePlayerForm
    {entry}
    prefill={prefill ?? (player ? { player } : { name })}
    clubId="7f0c7c1e-4f0a-4c39-9c39-1d8c3c1e6a10"
    {squad}
    {currency}
    bind:draft
    onsave={({ player, positions }, another) => (
      events.saved.push({ player, positions: [...positions], another }),
      events.result
    )}
    onback={() => events.backs++}
  />
  <output data-testid="draft">{JSON.stringify(draft)}</output>
</div>
