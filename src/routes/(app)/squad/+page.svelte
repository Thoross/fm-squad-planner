<!-- Where setup lands (ADR 0009 §7): the active club's squad, and *Add player*,
     the create form's add entry (ADR 0006). Each player shows their nation by
     flag and short name, their positions in FM's notation (ADR 0015 §6) and
     their stars as FM draws them. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Empty from '#lib/components/ui/empty/index.ts'
  import Nation from '#lib/design-system/Nation.svelte'
  import Stars from '#lib/design-system/Stars.svelte'
  import AddPlayerDialog from '#lib/players/AddPlayerDialog.svelte'
  import { squadOf } from '#lib/players/squad.ts'
  import { formatPositions } from '#lib/positions/notation.ts'

  const club = $derived(activeSave.activeClub)
  const squad = $derived(
    activeSave.current && club ? squadOf(activeSave.current.document, club.id) : [],
  )
</script>

<div class="mb-4 flex items-center justify-between gap-4">
  <h1 class="text-2xl font-bold">Squad</h1>
  {#if club}
    <AddPlayerDialog {squad} clubId={club.id} />
  {/if}
</div>

{#if squad.length === 0}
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
  <table class="w-full text-sm">
    <thead class="text-left text-muted-foreground">
      <tr>
        <th scope="col" class="py-2 font-medium">Name</th>
        <th scope="col" class="py-2 font-medium">Age</th>
        <th scope="col" class="py-2 font-medium">Nation</th>
        <th scope="col" class="py-2 font-medium">Positions</th>
        <th scope="col" class="py-2 font-medium">Current ability</th>
        <th scope="col" class="py-2 font-medium">Potential ability</th>
      </tr>
    </thead>
    <tbody>
      {#each squad as { player, positions, nation } (player.id)}
        <tr class="border-t border-border">
          <th scope="row" class="py-2 text-left font-medium">{player.name}</th>
          <td class="py-2">{player.age}</td>
          <td class="py-2">
            {#if nation}
              <Nation code={nation} dense />
            {/if}
          </td>
          <td class="py-2">{formatPositions(positions)}</td>
          <td class="py-2">
            <Stars
              rating={{
                kind: 'current_ability',
                stars: player.current_ability_stars,
                scale: player.current_ability_scale,
              }}
            />
          </td>
          <td class="py-2">
            <Stars
              rating={{
                kind: 'potential_ability',
                floor: player.potential_floor,
                ceiling: player.potential_ceiling,
              }}
            />
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
{/if}
