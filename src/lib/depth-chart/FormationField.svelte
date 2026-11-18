<!-- The formation field view (spec story 70): the chart as a pitch, attack at
     the top, each position drawn in its group's shape and its band's colour,
     with the first choice's name under it. A picture of what the grid says,
     so it is hidden from screen readers, which read the grid instead. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { fieldOf, type Shape } from './field.ts'

  let { save, formationId }: { save: SaveBundle; formationId: string } = $props()

  const rows = $derived(fieldOf(save, formationId))

  /** Each shape in a 24-unit box, centred. */
  const PATHS: Record<Shape, string> = {
    square: 'M3 3h18v18H3z',
    circle: 'M12 2a10 10 0 1 0 0.001 0z',
    diamond: 'M12 1l11 11-11 11L1 12z',
    triangle: 'M12 2l11 20H1z',
  }
</script>

<div
  aria-hidden="true"
  data-testid="formation-field"
  class="grid gap-3 rounded-lg border border-border bg-(--surface) p-3"
>
  {#each rows as row, r (r)}
    <div class="grid grid-cols-5 gap-1">
      {#each row as spot, c (c)}
        {#if spot}
          <div
            class="flex flex-col items-center gap-0.5 text-center"
            data-band={spot.band}
            data-shape={spot.shape}
            title={spot.group}
          >
            <svg viewBox="0 0 24 24" class="size-7" style:color={`var(--band-${spot.band})`}>
              <path d={PATHS[spot.shape]} fill="currentColor" />
            </svg>
            <span class="font-mono text-[0.625rem] font-semibold">{spot.code}</span>
            <span class="w-full truncate text-xs {spot.first ? '' : 'text-muted-foreground'}">
              {spot.first ?? '—'}
            </span>
          </div>
        {:else}
          <div></div>
        {/if}
      {/each}
    </div>
  {/each}
</div>
