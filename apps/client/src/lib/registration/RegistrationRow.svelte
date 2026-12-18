<!-- The registration row (ADR 0024 §2, ADR 0029 §6): directly under the shell
     header, a limit per limit that has a value (Squad always), wrapping rather
     than scrolling. Each limit is a plain group that reads its whole state.
     On Squad a Review registration link at its end, which opens the
     Registration screen on the active season, is the row's only control;
     elsewhere it has none. Nothing renders without an active season. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { RegistrationLimit, RegistrationRow } from '@thoross/fm-squad-planner-design-system'
  import type { Registration } from './registration.ts'
  import { rowBoxes } from './row.ts'
  import { openRegistration } from './registration-request.svelte.ts'

  let { registration, pathname = '' }: { registration: Registration | null; pathname?: string } =
    $props()
</script>

{#if registration}
  <RegistrationRow
    settingsHref={pathname === resolve('/(app)/squad') ? resolve('/(app)/registration') : undefined}
    onSettings={openRegistration}
  >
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
