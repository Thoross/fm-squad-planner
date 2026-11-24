<!-- Where setup lands (ADR 0009 §7): the active club's squad, *Add player*,
     the create form's add entry (ADR 0006), and *Sign a player*, its sign
     entry over the active season's buy list (ADR 0023 §6). Each player shows their nation by
     flag and short name, their positions in FM's notation (ADR 0015 §6) and
     their stars as FM draws them. A player's name opens them in the editor,
     and the Current ability header sorts by it through the ratings module
     (ADR 0012 §2): first team above youth, never interleaved. Each player
     carries their registration tags beside their name (ADR 0024 §3), and an unknown foreign
     status is answered in place through the one select, which gives way to
     `F` or nothing once answered (§4). A committed import lands here with its
     result notice (ADR 0014 §8). -->
<script lang="ts">
  import type { Player } from '@thoross/fm-squad-planner-shared'
  import { resolve } from '$app/paths'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Empty from '@thoross/fm-squad-planner-design-system/ui/empty'
  import { Nation, Select, Stars } from '@thoross/fm-squad-planner-design-system'
  import AddPlayerDialog from '#lib/players/AddPlayerDialog.svelte'
  import EditPlayerDialog from '#lib/players/EditPlayerDialog.svelte'
  import {
    COUNTS_AS_FOREIGN_OPTIONS,
    COUNTS_AS_FOREIGN_STORED,
    type CountsAsForeign,
  } from '#lib/players/draft.ts'
  import { squadOf } from '#lib/players/squad.ts'
  import { formatPositions } from '#lib/positions/notation.ts'
  import { byCurrentAbility } from '#lib/ratings/compare.ts'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import { playerTags } from '#lib/registration/tags.ts'
  import { saleOf, toggleSell } from '#lib/transfers/plan.ts'
  import SignPlayerDialog from '#lib/transfers/SignPlayerDialog.svelte'
  import { takeNoticeOnArrival } from '#lib/shell/arrival.ts'

  const club = $derived(activeSave.activeClub)
  const squad = $derived(
    activeSave.current && club ? squadOf(activeSave.current.document, club.id) : [],
  )
  /** In the save's order, or by current ability. */
  let byAbility = $state(false)
  const rows = $derived(
    byAbility ? [...squad].sort((a, b) => byCurrentAbility(a.player, b.player)) : squad,
  )
  /** The id of the player open in the editor. */
  let editing: string | null = $state(null)
  const edited = $derived(squad.find((member) => member.player.id === editing) ?? null)
  /** The registration counter, or `null` with no active season to measure against. */
  const counted = $derived(activeSave.registration)
  /** The squad screen always shows the active season, so Sell acts on its plan (ADR 0023 §2). */
  const season = $derived(activeSave.activeSeason)
  /** A committed import's result (ADR 0014 §8), until dismissed. */
  let importNotice: string | null = $state(takeNoticeOnArrival())

  function answerForeign(player: Player, key: CountsAsForeign): void {
    const counts_as_foreign = COUNTS_AS_FOREIGN_STORED[key]
    activeSave.edit([{ op: 'update', entity: 'player', row: { ...player, counts_as_foreign } }])
  }
</script>

<svelte:head>
  <title>Squad · FM Squad Planner</title>
</svelte:head>

<div class="mb-4 flex items-center justify-between gap-4">
  <h1 class="text-xl font-semibold">Squad</h1>
  {#if club}
    <div class="flex gap-2">
      <SignPlayerDialog clubId={club.id} />
      <AddPlayerDialog {squad} clubId={club.id} />
    </div>
  {/if}
</div>

{#if importNotice}
  <Alert.Root role="status" class="mb-4">
    <Alert.Description>{`Imported: ${importNotice}.`}</Alert.Description>
    <Alert.Action>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Dismiss the import notice"
        onclick={() => (importNotice = null)}>×</Button
      >
    </Alert.Action>
  </Alert.Root>
{/if}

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
        <th scope="col" class="py-2 font-medium" aria-sort={byAbility ? 'descending' : undefined}>
          <button
            type="button"
            class="cursor-pointer font-medium text-[inherit] hover:text-foreground"
            onclick={() => (byAbility = !byAbility)}
          >
            Current ability<span aria-hidden="true">{byAbility ? ' ↓' : ''}</span>
          </button>
        </th>
        <th scope="col" class="py-2 font-medium">Potential ability</th>
        {#if season}
          <th scope="col" class="py-2 font-medium">Sell</th>
        {/if}
      </tr>
    </thead>
    <tbody>
      {#each rows as { player, positions, nation } (player.id)}
        <tr class="border-t border-border">
          <!-- Named by the player alone: a screen reader repeats it in every cell. -->
          <th
            scope="row"
            class="py-2 text-left font-medium"
            aria-labelledby={`player-name-${player.id}`}
          >
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <button
                id={`player-name-${player.id}`}
                type="button"
                class="cursor-pointer text-left hover:underline"
                onclick={() => (editing = player.id)}
              >
                {player.name}
              </button>
              {#if counted}
                {@const tags = playerTags(counted, player)}
                <div class="flex flex-wrap items-center gap-1 font-normal">
                  {#if tags.some((tag) => tag.kind === 'foreign_unknown')}
                    <div class="w-32">
                      <Select
                        id={`foreign-${player.id}`}
                        label={`${player.name} counts as foreign`}
                        hideLabel
                        options={COUNTS_AS_FOREIGN_OPTIONS}
                        required
                        bind:value={
                          () => 'unknown', (key) => answerForeign(player, key as CountsAsForeign)
                        }
                      />
                    </div>
                  {/if}
                  <RegistrationTags tags={tags.filter((tag) => tag.kind !== 'foreign_unknown')} />
                </div>
              {/if}
            </div>
          </th>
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
          {#if season}
            {@const selling = saleOf(activeSave.current!.document, season.id, player.id) !== null}
            <td class="py-2">
              <Button
                variant={selling ? 'default' : 'outline'}
                size="sm"
                aria-pressed={selling}
                aria-label={`Sell ${player.name}`}
                onclick={() =>
                  activeSave.edit(toggleSell(activeSave.current!.document, season.id, player.id))}
              >
                Sell
              </Button>
            </td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
{/if}

{#if edited}
  {#key edited.player.id}
    <EditPlayerDialog member={edited} onclose={() => (editing = null)} />
  {/key}
{/if}
