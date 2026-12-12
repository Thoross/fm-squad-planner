<!-- The nation select inside a form, with the bound code shown. -->
<script lang="ts">
  import NationSelect from '#lib/design-system/NationSelect.svelte'

  let { value = null }: { value?: string | null } = $props()

  // svelte-ignore state_referenced_locally
  let picked = $state(value)
</script>

<form>
  <input aria-label="Before" />
  <NationSelect id="nationality" label="Nationality" bind:value={picked} />
</form>
<output data-testid="value">{picked ?? 'null'}</output>
