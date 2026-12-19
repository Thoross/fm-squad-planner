<!-- Current ability: a star slider, then the *Youth scale* switch it pairs
     with (ADR 0006 §3), then the slider's half-star hint, under the switch as
     Figma draws it and shown only while the slider has focus. Off means first team, the
     common case. Enter on the switch is forwarded as a submit, like the
     slider's, and never toggles it. -->
<script lang="ts">
  import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'
  import { Switch } from '#lib/components/ui/switch/index.ts'
  import { ratingDisplay } from '#lib/ratings/display.ts'
  import type { ErrorState } from './error-state.ts'
  import StarSlider from './StarSlider.svelte'
  import { submitOnEnter } from './submit-on-enter.ts'

  let {
    stars = $bindable(null),
    scale = $bindable('first_team'),
    ...errorState
  }: ErrorState & { stars?: number | null; scale?: CurrentAbilityScale } = $props()

  const id = $props.id()

  /** Before the switch's own handler, which would toggle on Enter. */
  function onkeydowncapture(event: KeyboardEvent) {
    if (submitOnEnter(event)) {
      event.stopPropagation()
    }
  }
</script>

<div class="current-ability">
  <StarSlider
    label="Current ability"
    {...errorState}
    bind:value={stars}
    hint={false}
    display={(value) => ratingDisplay({ kind: 'current_ability', stars: value, scale })}
  />
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="scale" {onkeydowncapture}>
    <Switch
      id="{id}-youth"
      bind:checked={() => scale === 'youth', (on) => (scale = on ? 'youth' : 'first_team')}
    />
    <label for="{id}-youth">Youth scale</label>
  </div>
  <span class="hint" aria-hidden="true">← → half a star · 3 then 5 = 3.5</span>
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
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .hint {
    visibility: hidden;
    font-size: var(--text-2xs);
    color: var(--text-muted);
  }
  .current-ability:has(:global([role='slider']:focus)) .hint {
    visibility: visible;
  }

  @media (width < 40rem) {
    .scale label {
      display: inline-flex;
      align-items: center;
      min-height: 2.75rem;
    }
  }
</style>
