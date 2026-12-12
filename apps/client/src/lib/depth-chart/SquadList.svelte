<!-- The squad beside the chart (ADR 0007 §§1, 4): the second Tab stop, a
     listbox with a roving tabindex, grouped *Not in this formation* then *In
     the chart*. ↑/↓ and Home/End move through both groups as one list, and
     Enter or a click opens *Place <name> at…*. Each row is named by where the
     player sits. Each row is a drag source, and the list a drop target that
     takes a dragged slot's player out of it (§2). Each row carries the
     player's registration tags (ADR 0024 §3), read-only, with their meanings
     read as part of the row's name. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import GripVerticalIcon from '@lucide/svelte/icons/grip-vertical'
  import { tick } from 'svelte'
  import { dragKey, dropKey } from './drop.ts'
  import { squadGroupsOf, squadRowId, type SquadRow } from './grid.ts'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import type { Registration } from '#lib/registration/registration.ts'
  import { tagsFor, withTags } from '#lib/registration/tags.ts'

  let {
    save,
    formationId,
    current = $bindable(null),
    registration = null,
    onopen,
  }: {
    save: SaveBundle
    formationId: string
    /** The roving row's player, kept by the page so focus can come back to it. */
    current?: string | null
    /** The registration counter, for each player's tags; none without it. */
    registration?: Registration | null
    onopen: (playerId: string) => void
  } = $props()

  const groups = $derived(squadGroupsOf(save, formationId))
  const rows = $derived([...groups.unassigned, ...groups.inChart])
  const tagsOf = $derived(tagsFor(save, registration))
  const at = $derived(
    Math.max(
      0,
      rows.findIndex((row) => row.id === current),
    ),
  )

  async function onkeydown(event: KeyboardEvent) {
    const to = {
      ArrowUp: Math.max(0, at - 1),
      ArrowDown: Math.min(rows.length - 1, at + 1),
      Home: 0,
      End: rows.length - 1,
    }[event.key]
    if (event.key === 'Enter') {
      event.preventDefault()
      onopen(rows[at].id)
      return
    }
    if (to === undefined) {
      return
    }
    event.preventDefault()
    current = rows[to].id
    await tick()
    document.getElementById(squadRowId(rows[to].id))?.focus()
  }
</script>

{#snippet group(label: string, id: string, members: readonly SquadRow[])}
  <!-- One column beside the pitch; a multi-column grid when it wraps below. -->
  <div
    role="group"
    aria-labelledby={id}
    class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-x-3 gap-y-0.5"
  >
    <div
      {id}
      role="presentation"
      class="col-span-full pt-2 text-xs font-semibold text-muted-foreground"
    >
      {label}
    </div>
    {#each members as row (row.id)}
      {@const tags = tagsOf(row.id)}
      <!-- Keys go to the listbox around it. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        role="option"
        id={squadRowId(row.id)}
        aria-selected={row === rows[at]}
        aria-label={withTags(row.label, tags)}
        tabindex={row === rows[at] ? 0 : -1}
        data-drag={dragKey({ kind: 'player', playerId: row.id })}
        class="group flex cursor-grab touch-none items-center gap-1 rounded-md px-1 py-1 text-sm outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        onclick={() => {
          current = row.id
          onopen(row.id)
        }}
        onfocus={() => (current = row.id)}
      >
        <GripVerticalIcon
          aria-hidden="true"
          data-testid="grip"
          class="size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100"
        />
        <span class="flex-1 truncate">{row.name}</span>
        <RegistrationTags {tags} />
        <span class="shrink-0 font-mono text-xs text-muted-foreground" aria-hidden="true">
          {row.seats.join(', ')}
        </span>
      </div>
    {/each}
  </div>
{/snippet}

{#if rows.length === 0}
  <p class="text-sm text-muted-foreground">The squad is empty.</p>
{:else}
  <div
    role="listbox"
    aria-label="Squad"
    tabindex="-1"
    class="grid content-start rounded-md data-[drop-over]:ring-2 data-[drop-over]:ring-primary"
    data-drop={dropKey({ kind: 'squad' })}
    {onkeydown}
  >
    {#if groups.unassigned.length > 0}
      {@render group('Not in this formation', 'squad-unassigned', groups.unassigned)}
    {/if}
    {#if groups.inChart.length > 0}
      {@render group('In the chart', 'squad-in-chart', groups.inChart)}
    {/if}
  </div>
{/if}
