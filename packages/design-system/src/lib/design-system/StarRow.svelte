<!-- The five stars of a rating as FM draws them: gold, grey and hollow, with no
     chip, texture or extra glyph (client ticket 03, variant A). Drawing only:
     it is aria-hidden, and whatever holds it carries the name. Each star is its
     own 24-unit SVG split at x = 12, which lands on a whole pixel because every
     size is even. -->
<script lang="ts" module>
  import type { StarHalf } from '#lib/ratings/display.ts'

  /** `sm` 12px dense, `md` 14px squad table, `16` 16px position cards, `lg` 20px detail. No other sizes (a star slider draws `lg` at 24px on a phone). */
  export type StarSize = 'sm' | 'md' | '16' | 'lg'

  /** The paint for each kind of half star. Youth and headroom are the same grey. */
  export const FILL: Record<StarHalf, string> = {
    gold: 'var(--star-gold)',
    youth: 'var(--star-grey)',
    headroom: 'var(--star-grey)',
    empty: 'none',
  }
</script>

<script lang="ts">
  let {
    halves,
    size = 'md',
    stars = $bindable([]),
  }: {
    /** The ten half stars, left to right. */
    halves: readonly StarHalf[]
    size?: StarSize
    /** The five star elements, for a caller that maps a pointer onto them. */
    stars?: SVGSVGElement[]
  } = $props()

  const id = $props.id()

  const STAR =
    'M12 2.5l2.94 6.08 6.56.95-4.75 4.63 1.12 6.54L12 17.6l-5.87 3.1 1.12-6.54L2.5 9.53l6.56-.95z'

  const sides = ['left', 'right'] as const
  const starIndexes = [0, 1, 2, 3, 4] as const
</script>

<span class={`stars size ${size === '16' ? 's16' : size}`} aria-hidden="true">
  {#each starIndexes as star (star)}
    <svg viewBox="0 0 24 24" bind:this={stars[star]}>
      {#if star === 0}
        <defs>
          <clipPath id={`${id}-${sides[0]}`}><rect width="12" height="24" /></clipPath>
          <clipPath id={`${id}-${sides[1]}`}><rect x="12" width="12" height="24" /></clipPath>
        </defs>
      {/if}
      {#each sides as side, sideIndex (side)}
        {@const half = halves[star * 2 + sideIndex]}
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

<style>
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
    &.s16 {
      --size: var(--star-16);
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
</style>
