<!-- The registration row (ADR 0024 §2, ADR 0029 §6): directly under the shell
     header, a limit per limit that has a value (Squad always), wrapping rather
     than scrolling. Each limit is a plain group that reads its whole state,
     and the Season settings link, which opens season settings on the active
     season, is the row's only control. Nothing renders without an active
     season. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { RegistrationLimit, RegistrationRow } from '@thoross/fm-squad-planner-design-system'
  import type { Registration } from './registration.ts'
  import { rowBoxes } from './row.ts'
  import { openSeasonSettings } from './season-settings-request.svelte.ts'

  let { registration }: { registration: Registration | null } = $props()

  /** Season settings' own section of the settings screen. */
  const seasonSettings = `${resolve('/(app)/settings')}#season-settings`
</script>

{#if registration}
  <RegistrationRow settingsHref={seasonSettings} onSettings={openSeasonSettings}>
    {#each rowBoxes(registration) as box (box.key)}
      <RegistrationLimit
        name={box.name}
        count={box.count}
        unknown={box.unknown}
        limit={box.limit}
        minimum={box.minimum}
        status={box.status}
        hint={box.hint}
      />
    {/each}
  </RegistrationRow>
{/if}
