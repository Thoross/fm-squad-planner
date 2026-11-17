<!-- Where setup lands (ADR 0009 §7). Adding a player is ticket 09. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'

  const players = $derived(
    activeSave.current?.document.players.filter((p) => p.club_id === activeSave.activeClub?.id) ??
      [],
  )
</script>

<h1>Squad</h1>
{#if players.length === 0}
  <p>No players yet.</p>
  <p><a href={resolve('/(app)/import')}>Import a squad from FM</a></p>
{:else}
  <ul>
    {#each players as player (player.id)}
      <li>{player.name}</li>
    {/each}
  </ul>
{/if}
