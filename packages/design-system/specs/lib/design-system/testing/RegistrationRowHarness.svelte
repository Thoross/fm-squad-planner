<script lang="ts">
  import RegistrationLimit from '#lib/design-system/RegistrationLimit.svelte'
  import RegistrationRow from '#lib/design-system/RegistrationRow.svelte'

  let {
    onSettings,
    bare = false,
    href = '#season',
  }: { onSettings?: (e: MouseEvent) => void; bare?: boolean; href?: string | null } = $props()
</script>

{#if bare}
  <RegistrationRow settingsHref="#season" />
{:else}
  <RegistrationRow settingsHref={href ?? undefined} {onSettings}>
    <RegistrationLimit name="Squad" count={24} />
    <RegistrationLimit name="Foreign" count={10} limit={17} status="ok" hint="7 places free" />
  </RegistrationRow>
{/if}
