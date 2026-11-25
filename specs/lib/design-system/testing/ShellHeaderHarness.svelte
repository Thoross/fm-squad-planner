<script lang="ts">
  import ShellHeader from '#lib/design-system/ShellHeader.svelte'
  import ShellHeaderAccount from '#lib/design-system/ShellHeaderAccount.svelte'
  import ShellHeaderEnd from '#lib/design-system/ShellHeaderEnd.svelte'
  import ShellHeaderNav from '#lib/design-system/ShellHeaderNav.svelte'

  let { banner, bare = false }: { banner?: string; bare?: boolean } = $props()
</script>

{#if bare}
  <ShellHeader context="Club A · 2025/26" />
  <ShellHeaderEnd />
{:else}
  <ShellHeader context="Club A · 2025/26" {banner}>
    <ShellHeaderNav
      items={[
        { label: 'Depth chart', href: '#chart', current: true },
        { label: 'Squad', href: '#squad' },
      ]}
    />
    <ShellHeaderEnd>
      <ShellHeaderAccount initials="BB" />
      <ShellHeaderAccount initials="JD" label="Account: Jo Doe" />
    </ShellHeaderEnd>
  </ShellHeader>
{/if}
