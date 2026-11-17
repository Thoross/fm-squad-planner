<!-- A DatePicker under a label, with its bound value shown, for the spec. -->
<script lang="ts">
  import DatePicker from '#lib/design-system/DatePicker.svelte'

  let bound = $state('2025-07-01')
</script>

<label for="when">When</label>
<DatePicker id="when" bind:value={bound} describedby="when-hint" />
<p id="when-hint">A hint</p>
<output>{bound}</output>
