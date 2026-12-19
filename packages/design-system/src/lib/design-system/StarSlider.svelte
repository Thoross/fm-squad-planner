<!-- One star rating, set by keyboard or pointer (ADR 0006 §3, amended by ADR
     0016 §7). An ARIA slider with one Tab stop, drawing the stars with no text
     beside them: the text form of the slider's own value is its
     aria-valuetext. Enter is forwarded as a submit to the surrounding form,
     since a slider has no implicit submission. -->
<script lang="ts">
  import type { RatingDisplay, StarHalf } from '#lib/ratings/display.ts'
  import {
    STAR_MAX,
    STAR_MIN,
    sliderKey,
    valueAtPointer,
    type PendingDigit,
  } from '#lib/ratings/slider.ts'
  import type { ErrorState } from './error-state.ts'
  import StarRow from './StarRow.svelte'
  import { submitOnEnter } from './submit-on-enter.ts'

  let {
    label,
    value = $bindable(null),
    display,
    min = STAR_MIN,
    hint = true,
    'aria-invalid': invalid,
    'aria-describedby': describedby,
  }: ErrorState & {
    label: string
    /** `null` while the rating is not set. */
    value?: number | null
    /**
     * What the stars draw and the slider says at `value`. The halves may draw
     * more than this slider sets (a potential floor draws the whole range), but
     * the text is this slider's own value.
     */
    display: (value: number) => Pick<RatingDisplay, 'halves' | 'text'>
    min?: number
    /** The half-star hint under the focused slider; off where the field shows its own. */
    hint?: boolean
  } = $props()

  const id = $props.id()
  const EMPTY: StarHalf[] = Array(10).fill('empty')
  const shown = $derived(value === null ? null : display(value))

  let slider: HTMLElement
  let stars: SVGSVGElement[] = $state([])
  let pending: PendingDigit | null = null

  export function focus() {
    slider.focus()
  }

  function onkeydown(event: KeyboardEvent) {
    if (submitOnEnter(event)) {
      return
    }
    const change = sliderKey({ value, min, pending }, event.key, Date.now())
    if (change === null) {
      return
    }
    event.preventDefault()
    pending = change.pending
    value = change.value
  }

  function follow(event: PointerEvent) {
    value = valueAtPointer(
      event.clientX,
      stars.map((star) => star.getBoundingClientRect()),
      min,
    )
  }

  function onpointerdown(event: PointerEvent) {
    if (event.button !== 0) {
      return
    }
    event.preventDefault()
    slider.focus()
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    follow(event)
  }

  function onpointermove(event: PointerEvent) {
    if ((event.currentTarget as Element).hasPointerCapture(event.pointerId)) {
      follow(event)
    }
  }
</script>

<div class="field">
  <span class="label" id="{id}-label">{label}</span>
  <span
    bind:this={slider}
    class="slider"
    role="slider"
    tabindex="0"
    aria-labelledby="{id}-label"
    aria-invalid={invalid}
    aria-describedby={describedby}
    aria-valuemin={min}
    aria-valuemax={STAR_MAX}
    aria-valuenow={value === null ? undefined : Math.max(value, min)}
    aria-valuetext={shown?.text ?? 'not set'}
    {onkeydown}
    {onpointerdown}
    {onpointermove}
  >
    <StarRow halves={shown?.halves ?? EMPTY} size="lg" bind:stars />
  </span>
  {#if hint}
    <span class="hint" aria-hidden="true">← → half a star · 3 then 5 = 3.5</span>
  {/if}
</div>

<style>
  .field {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
  }
  .label {
    font-size: var(--text-sm);
    font-weight: 600;
  }
  .slider {
    display: inline-flex;
    padding: var(--space-1) var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    cursor: pointer;
    touch-action: none;
    user-select: none;

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    &:focus ~ .hint {
      visibility: visible;
    }
  }
  /* Phone: each star drawn at 24px in a 44px target. */
  @media (width < 40rem) {
    /* (44 − 24 − a 1px border each side) / 2 = 9px, so each star sits in a 44px square. */
    .slider {
      padding: 9px;
    }
    .slider :global(.stars.size) {
      --size: var(--star-24);
      /* 24px star + 20px gap: one star per 44px. */
      --gap: 20px;
    }
  }
  .hint {
    visibility: hidden;
    font-size: var(--text-2xs);
    color: var(--text-muted);
  }
</style>
