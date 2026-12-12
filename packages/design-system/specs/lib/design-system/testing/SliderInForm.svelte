<!-- A star slider inside a form, with its value bound and submits reported. -->
<script lang="ts">
  import StarSlider from '#lib/design-system/StarSlider.svelte'
  import { ratingDisplay } from '#lib/ratings/display.ts'

  let {
    value = null,
    min,
    onsubmit = () => {},
  }: { value?: number | null; min?: number; onsubmit?: () => void } = $props()

  // svelte-ignore state_referenced_locally
  let current = $state(value)
</script>

<form
  onsubmit={(event) => {
    event.preventDefault()
    onsubmit()
  }}
>
  <button type="button">Before</button>
  <StarSlider
    label="Current ability"
    bind:value={current}
    {min}
    display={(stars) => ratingDisplay({ kind: 'current_ability', stars, scale: 'first_team' })}
  />
  <button type="button">After</button>
</form>
