<!-- The depth chart (ADR 0007 §1): one Tab stop, an ARIA grid with positions
     as rows and ranks as columns, and a roving tabindex. ↑/↓ change position,
     ←/→ and Home/End change rank, Enter or a click opens *Who plays DC #2?*,
     Alt+←/→ move the player a rank, and Delete or Backspace take them out of
     the slot. Nothing here can delete a player (§4). The grid only reports
     what was asked for; the page makes the edit and announces it. Every cell
     is a drop target and every filled one a drag source (§2), for the page's
     drag to read. Each player carries their registration tags (ADR 0024 §3),
     read-only, with their meanings read as part of the slot's name. -->
<script lang="ts">
  import GripVerticalIcon from '@lucide/svelte/icons/grip-vertical'
  import { tick } from 'svelte'
  import { dragKey, dropKey } from './drop.ts'
  import { cellId, gridOf, moveCursor, type Cursor } from './grid.ts'
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
  import type { Registration } from '#lib/registration/registration.ts'
  import { tagsFor, withTags } from '#lib/registration/tags.ts'

  let {
    save,
    formationId,
    cursor = $bindable({ row: 0, col: 0 }),
    registration = null,
    onopen,
    onreorder,
    onremove,
  }: {
    save: SaveBundle
    formationId: string
    /** The roving cell, which the page keeps so focus can come back to it. */
    cursor?: Cursor
    /** The registration counter, for each player's tags; none without it. */
    registration?: Registration | null
    /** Enter or a click on a slot. */
    onopen: (positionId: string, rank: number) => void
    /** Alt+← (`-1`) or Alt+→ (`1`) on a filled slot. */
    onreorder: (positionId: string, playerId: string, by: -1 | 1) => void
    /** Delete or Backspace on a filled slot. */
    onremove: (positionId: string, playerId: string) => void
  } = $props()

  const rows = $derived(gridOf(save, formationId))
  const tagsOf = $derived(tagsFor(save, registration))
  /** The cursor kept on the grid as rows and depths change. */
  const at = $derived.by(() => {
    const row = Math.min(cursor.row, rows.length - 1)
    return { row, col: Math.min(cursor.col, rows[row].cells.length - 1) }
  })

  async function focusCursor() {
    await tick()
    const row = rows[at.row]
    document.getElementById(cellId(row.positionId, at.col + 1))?.focus()
  }

  function onkeydown(event: KeyboardEvent) {
    const row = rows[at.row]
    const player = row.cells[at.col].player
    if (event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      const by = event.key === 'ArrowLeft' ? -1 : 1
      // Only a swap with a filled neighbour moves anyone; the cursor then
      // follows the player to their new rank.
      if (player !== null && row.cells[at.col + by]?.player) {
        onreorder(row.positionId, player.id, by)
        cursor = { row: at.row, col: at.col + by }
        void focusCursor()
      }
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      onopen(row.positionId, at.col + 1)
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      if (player !== null) {
        onremove(row.positionId, player.id)
      }
      return
    }
    const next = moveCursor(rows, at, event.key)
    if (next !== null) {
      event.preventDefault()
      cursor = next
      void focusCursor()
    }
  }
</script>

<div role="grid" aria-label="Depth chart" class="grid gap-1" {onkeydown} tabindex="-1">
  {#each rows as row, r (row.positionId)}
    <div role="row" class="flex items-stretch gap-1">
      <div
        role="rowheader"
        class="flex w-16 shrink-0 items-center font-mono text-xs font-semibold"
        title={row.group}
      >
        {row.code}
      </div>
      {#each row.cells as cell, c (cell.rank)}
        {@const current = r === at.row && c === at.col}
        {@const tags = cell.player ? tagsOf(cell.player.id) : []}
        <!-- Keys go to the grid around it. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          role="gridcell"
          id={cellId(row.positionId, cell.rank)}
          tabindex={current ? 0 : -1}
          aria-label={withTags(cell.name, tags)}
          data-drop={dropKey({ kind: 'slot', positionId: row.positionId, rank: cell.rank })}
          data-drag={cell.player
            ? dragKey({ kind: 'slot', positionId: row.positionId, playerId: cell.player.id })
            : undefined}
          class="group relative flex min-h-9 w-40 flex-col justify-center rounded-md border px-2 py-1 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[drop-over]:ring-2 data-[drop-over]:ring-primary {cell.player
            ? 'border-border-strong cursor-grab touch-none bg-(--raised) pr-6 select-none'
            : 'cursor-pointer border-dashed border-border text-muted-foreground'}"
          onclick={() => {
            cursor = { row: r, col: c }
            onopen(row.positionId, cell.rank)
          }}
          onfocus={() => (cursor = { row: r, col: c })}
        >
          {#if cell.player}
            <GripVerticalIcon
              aria-hidden="true"
              data-testid="grip"
              class="absolute top-1/2 right-1 size-4 -translate-y-1/2 text-muted-foreground opacity-0 group-hover:opacity-100"
            />
            <span class="truncate font-medium">{cell.player.name}</span>
            <span class="flex flex-wrap items-center gap-1">
              <span class="text-xs text-muted-foreground" aria-hidden="true">
                {cell.player.outOfPosition
                  ? `${cell.player.ability} · out of position`
                  : cell.player.ability}
              </span>
              <RegistrationTags {tags} />
            </span>
          {:else}
            <span aria-hidden="true">{`#${cell.rank}`}</span>
          {/if}
        </div>
      {/each}
    </div>
  {/each}
</div>
