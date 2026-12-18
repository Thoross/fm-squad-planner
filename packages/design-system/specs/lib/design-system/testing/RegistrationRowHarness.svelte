<script lang="ts">
  import RegistrationLimit from '#lib/design-system/RegistrationLimit.svelte'
  import RegistrationRow from '#lib/design-system/RegistrationRow.svelte'

  let {
    onSettings,
    bare = false,
    label,
  }: { onSettings?: (e: MouseEvent) => void; bare?: boolean; label?: string } = $props()
</script>

{#if bare}
  <RegistrationRow settingsHref="#season" />
{:else}
  <RegistrationRow settingsHref="#season" {onSettings} {label}>
    <RegistrationLimit name="Squad" count={24} />
    <RegistrationLimit name="Foreign" count={10} limit={17} status="ok" hint="7 places free" />
  </RegistrationRow>
{/if}
