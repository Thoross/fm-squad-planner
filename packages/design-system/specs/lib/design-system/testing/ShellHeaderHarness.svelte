<script lang="ts">
  import { Button } from '#lib/components/ui/button/index.ts'
  import ShellHeader from '#lib/design-system/ShellHeader.svelte'
  import ShellHeaderAccount from '#lib/design-system/ShellHeaderAccount.svelte'
  import ShellHeaderClubButton from '#lib/design-system/ShellHeaderClubButton.svelte'
  import ShellHeaderContext from '#lib/design-system/ShellHeaderContext.svelte'
  import ShellHeaderEnd from '#lib/design-system/ShellHeaderEnd.svelte'
  import ShellHeaderNav from '#lib/design-system/ShellHeaderNav.svelte'

  let {
    banner,
    bare = false,
    switcher = false,
    undo = false,
    linked = false,
  }: {
    banner?: string
    bare?: boolean
    switcher?: boolean
    undo?: boolean
    linked?: boolean
  } = $props()
</script>

{#if bare}
  <ShellHeader />
  <ShellHeaderEnd />
{:else}
  <ShellHeader>
    {#if switcher}
      <ShellHeaderContext club="Club A" season="2025/26">
        <ShellHeaderClubButton />
      </ShellHeaderContext>
    {:else}
      <ShellHeaderContext club="Club A" season="2025/26" {banner} />
    {/if}
    <ShellHeaderNav
      items={[
        { label: 'Depth chart', href: '#chart', current: true },
        { label: 'Squad', href: '#squad' },
      ]}
    />
    <ShellHeaderEnd>
      {#if undo}
        <!-- A dialog trigger, as the client's is: its data-slot is not "button". -->
        <Button variant="outline" size="sm" data-slot="dialog-trigger">Advance Season</Button>
        <Button variant="outline" size="sm">Undo Advance Season: 2027/28</Button>
      {/if}
      <ShellHeaderAccount initials="BB" />
      <ShellHeaderAccount initials="JD" label="Account: Jo Doe" />
      {#if linked}
        <ShellHeaderAccount initials="" label="Your account" href="#account">
          <svg data-testid="glyph" aria-hidden="true"></svg>
        </ShellHeaderAccount>
      {/if}
    </ShellHeaderEnd>
  </ShellHeader>
{/if}
