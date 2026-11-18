<!-- The squad beside the chart (ADR 0007 §§1, 4): the second Tab stop, a
     listbox with a roving tabindex, grouped *Not in this formation* then *In
     the chart*. ↑/↓ and Home/End move through both groups as one list, and
     Enter or a click opens *Place <name> at…*. Each row is named by where the
     player sits. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { tick } from 'svelte'
  import { squadGroupsOf, squadRowId, type SquadRow } from './grid.ts'

  let {
    save,
    formationId,
    current = $bindable(null),
    onopen,
  }: {
    save: SaveBundle
    formationId: string
    /** The roving row's player, kept by the page so focus can come back to it. */
    current?: string | null
    onopen: (playerId: string) => void
  } = $props()

  const groups = $derived(squadGroupsOf(save, formationId))
  const rows = $derived([...groups.unassigned, ...groups.inChart])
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
  <div role="group" aria-labelledby={id} class="grid gap-0.5">
    <div {id} role="presentation" class="pt-2 text-xs font-semibold text-muted-foreground">
      {label}
    </div>
    {#each members as row (row.id)}
      <!-- Keys go to the listbox around it. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <div
        role="option"
        id={squadRowId(row.id)}
        aria-selected={row === rows[at]}
        aria-label={row.label}
        tabindex={row === rows[at] ? 0 : -1}
        class="flex cursor-pointer items-baseline justify-between gap-2 rounded-md px-2 py-1 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
        onclick={() => {
          current = row.id
          onopen(row.id)
        }}
        onfocus={() => (current = row.id)}
      >
        <span class="truncate">{row.name}</span>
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
  <div role="listbox" aria-label="Squad" tabindex="-1" class="grid" {onkeydown}>
    {#if groups.unassigned.length > 0}
      {@render group('Not in this formation', 'squad-unassigned', groups.unassigned)}
    {/if}
    {#if groups.inChart.length > 0}
      {@render group('In the chart', 'squad-in-chart', groups.inChart)}
    {/if}
  </div>
{/if}
