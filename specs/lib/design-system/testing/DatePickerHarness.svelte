<!-- A DatePicker under a label, with its bound value shown, for the spec. -->
<script lang="ts">
  import DatePicker from '#lib/design-system/DatePicker.svelte'

  let { initial = '2025-07-01' }: { initial?: string | null } = $props()

  // svelte-ignore state_referenced_locally
  let bound = $state(initial)
</script>

<label for="when">When</label>
<DatePicker id="when" bind:value={bound} aria-describedby="when-hint" />
<p id="when-hint">A hint</p>
<output>{bound}</output>
