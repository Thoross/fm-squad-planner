<!-- Current ability: a star slider, then the *Youth scale* checkbox it pairs
     with (ADR 0006 §3). Unchecked means first team, the common case. Enter on
     the checkbox is forwarded as a submit, like the slider's. -->
<script lang="ts">
  import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'
  import { ratingDisplay } from '#lib/ratings/display.ts'
  import type { ErrorState } from './error-state.ts'
  import StarSlider from './StarSlider.svelte'
  import { submitOnEnter } from './submit-on-enter.ts'

  let {
    stars = $bindable(null),
    scale = $bindable('first_team'),
    ...errorState
  }: ErrorState & { stars?: number | null; scale?: CurrentAbilityScale } = $props()
</script>

<div class="current-ability">
  <StarSlider
    label="Current ability"
    {...errorState}
    bind:value={stars}
    display={(value) => ratingDisplay({ kind: 'current_ability', stars: value, scale })}
  />
  <label class="scale">
    <input
      type="checkbox"
      checked={scale === 'youth'}
      onchange={(event) => (scale = event.currentTarget.checked ? 'youth' : 'first_team')}
      onkeydown={submitOnEnter}
    />
    Youth scale
  </label>
</div>

<style>
  .current-ability {
    display: grid;
    justify-items: start;
    gap: var(--space-1);
  }
  .scale {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-sm);
  }
  @media (width < 40rem) {
    .scale {
      min-height: 2.75rem;
    }
  }
</style>
