<!-- Where setup lands (ADR 0009 §7). Adding a player is ticket 09. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Empty from '#lib/components/ui/empty/index.ts'

  const players = $derived(
    activeSave.current?.document.players.filter((p) => p.club_id === activeSave.activeClub?.id) ??
      [],
  )
</script>

<h1>Squad</h1>
{#if players.length === 0}
  <Empty.Root class="border border-dashed">
    <Empty.Header>
      <Empty.Title>No players yet.</Empty.Title>
      <Empty.Description
        >Bring your squad in from Football Manager to start planning.</Empty.Description
      >
    </Empty.Header>
    <Empty.Content>
      <Button href={resolve('/(app)/import')}>Import a squad from FM</Button>
    </Empty.Content>
  </Empty.Root>
{:else}
  <ul>
    {#each players as player (player.id)}
      <li>{player.name}</li>
    {/each}
  </ul>
{/if}
