<!-- A rating drawn exactly as FM draws it: gold, grey and hollow, with no chip,
     texture or extra glyph (client ticket 03, variant A). The non-colour
     channel is the short text form, which is the accessible name and shows on
     hover and focus. Each star is its own 24-unit SVG split at x = 12, which
     lands on a whole pixel because every size is even. -->
<script lang="ts" module>
  /** `sm` 12px dense, `md` 14px squad table, `lg` 20px detail. No other sizes. */
  export type StarSize = 'sm' | 'md' | 'lg'
</script>

<script lang="ts">
  import { ratingDisplay, type Rating, type StarHalf } from '#lib/ratings/display.ts'

  let { rating, size = 'md' }: { rating: Rating; size?: StarSize } = $props()

  const id = $props.id()
  const shown = $derived(ratingDisplay(rating))

  const STAR =
    'M12 2.5l2.94 6.08 6.56.95-4.75 4.63 1.12 6.54L12 17.6l-5.87 3.1 1.12-6.54L2.5 9.53l6.56-.95z'

  const FILL: Record<StarHalf, string> = {
    gold: 'var(--star-gold)',
    youth: 'var(--star-grey)',
    headroom: 'var(--star-grey)',
    empty: 'none',
  }

  const sides = ['left', 'right'] as const
  const starIndexes = [0, 1, 2, 3, 4] as const
</script>

<!-- Focusable, because focus is how a keyboard user reveals the text form. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<span
  class={`rating size ${size}`}
  role="img"
  tabindex="0"
  aria-labelledby="{id}-text"
  aria-describedby="{id}-label"
>
  <span class="stars" aria-hidden="true">
    {#each starIndexes as star (star)}
      <svg viewBox="0 0 24 24">
        {#if star === 0}
          <defs>
            <clipPath id={`${id}-${sides[0]}`}><rect width="12" height="24" /></clipPath>
            <clipPath id={`${id}-${sides[1]}`}><rect x="12" width="12" height="24" /></clipPath>
          </defs>
        {/if}
        {#each sides as side, sideIndex (side)}
          {@const half = shown.halves[star * 2 + sideIndex]}
          <path
            d={STAR}
            clip-path={`url(#${id}-${side})`}
            fill={FILL[half]}
            stroke={half === 'empty' ? 'var(--star-hollow)' : 'none'}
            stroke-width="1.6"
            stroke-linejoin="round"
          />
        {/each}
      </svg>
    {/each}
  </span>
  <span class="text" id="{id}-text">{shown.text}</span>
  <span id="{id}-label" hidden>{shown.label}</span>
</span>

<style>
  .rating {
    position: relative;
    display: inline-flex;
    vertical-align: middle;
    border-radius: var(--radius-sm);
  }
  .stars {
    display: inline-flex;
    gap: var(--gap);
  }
  .size {
    &.sm {
      --size: var(--star-sm);
      --gap: var(--space-0);
    }
    &.md {
      --size: var(--star-md);
      --gap: var(--space-0);
    }
    &.lg {
      --size: var(--star-lg);
      --gap: 3px;
    }
  }
  svg {
    display: block;
    width: var(--size);
    height: var(--size);
    overflow: visible;
  }
  .text {
    visibility: hidden;
    position: absolute;
    bottom: calc(100% + var(--space-1));
    left: 50%;
    translate: -50% 0;
    z-index: 1;
    padding: var(--space-0) var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--chrome-bg);
    color: var(--chrome-text);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
    white-space: nowrap;
    pointer-events: none;
  }
  .rating:hover .text,
  .rating:focus .text {
    visibility: visible;
  }
  .rating:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
