<!-- Potential ability (ADR 0006 §3, amended by ADR 0016 §7.2). A fixed
     potential is one *Potential* slider with **+ Add a ceiling**; a range is
     *Potential floor* and *Potential ceiling*, with a × that makes it fixed
     again. The ceiling moves with a fixed floor, stays put once set above it,
     is pushed up when the floor passes it, and never goes below the floor. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { potentialAbilityHalves, starFigure } from '#lib/ratings/display.ts'
  import { STAR_MAX, ceilingOpenedAbove, isRange, withFloor } from '#lib/ratings/slider.ts'
  import type { ErrorState } from './error-state.ts'
  import StarSlider from './StarSlider.svelte'

  let {
    floor = $bindable(null),
    ceiling = $bindable(null),
    ...errorState
  }: ErrorState & { floor?: number | null; ceiling?: number | null } = $props()

  const ceilingDiffers = $derived(isRange(floor, ceiling))
  // The range shows only while the ceiling differs from the floor (ADR 0016
  // §7.2), but it is held open while focus is inside the field, so a slider in
  // use is never swapped out from under the keyboard or pointer.
  let heldOpen = $state(false)
  const ranged = $derived(heldOpen || ceilingDiffers)

  function onfocusout(event: FocusEvent) {
    const field = event.currentTarget as HTMLElement
    if (!field.contains(event.relatedTarget as Node | null)) {
      heldOpen = false
    }
  }

  // Both sliders draw the whole range, but each reads only its own end.
  const floorDisplay = (stars: number) => ({
    halves: potentialAbilityHalves(stars, ceiling ?? stars),
    text: starFigure(stars),
  })
  // The ceiling shows only once a floor is set, so it is given that floor.
  const ceilingDisplay = (from: number) => (stars: number) => ({
    halves: potentialAbilityHalves(from, stars),
    text: starFigure(stars),
  })

  let ceilingSlider: StarSlider | undefined = $state()
  let addCeiling: HTMLButtonElement | null | undefined = $state()
  let floorSlider: StarSlider

  function setFloor(next: number | null) {
    heldOpen = ranged
    if (next === null) {
      return
    }
    const moved = withFloor(floor, ceiling, next)
    floor = moved.floor
    ceiling = moved.ceiling
  }

  function setCeiling(next: number | null) {
    heldOpen = ranged
    ceiling = next
  }

  async function openCeiling(from: number) {
    heldOpen = true
    ceiling = ceilingOpenedAbove(from)
    await tick()
    ceilingSlider?.focus()
  }

  async function makeFixed() {
    heldOpen = false
    ceiling = floor
    await tick()
    ;(addCeiling ?? floorSlider).focus()
  }
</script>

<div class="potential" {onfocusout}>
  <StarSlider
    bind:this={floorSlider}
    label={ranged ? 'Potential floor' : 'Potential'}
    {...errorState}
    bind:value={() => floor, setFloor}
    display={floorDisplay}
  />
  {#if ranged && floor !== null}
    {@const from = floor}
    <div class="ceiling">
      <StarSlider
        bind:this={ceilingSlider}
        label="Potential ceiling"
        {...errorState}
        min={from}
        bind:value={() => ceiling, setCeiling}
        display={ceilingDisplay(from)}
      />
      <button type="button" class="remove" aria-label="Remove the ceiling" onclick={makeFixed}>
        ×
      </button>
    </div>
  {:else if floor !== null && floor < STAR_MAX}
    {@const from = floor}
    <button type="button" class="add" bind:this={addCeiling} onclick={() => openCeiling(from)}>
      + Add a ceiling
    </button>
  {/if}
</div>

<style>
  /* The ceiling, or + Add a ceiling, sits to the right of the floor. */
  .potential {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--space-1) var(--space-4);
  }
  .add {
    align-self: center;
  }
  .ceiling {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  button {
    padding: var(--space-0) var(--space-1);
    border-radius: var(--radius-sm);
    font-size: var(--text-sm);
    color: var(--text-muted);

    &:hover {
      color: var(--text);
    }
    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 1px;
    }
    @media (width < 40rem) {
      min-width: 2.75rem;
      min-height: 2.75rem;
    }
  }
</style>
