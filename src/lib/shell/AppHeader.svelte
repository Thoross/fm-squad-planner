<!-- The shell header (ADR 0009 §12): a context line that always names the club
     and the active season, screen navigation, the theme switch (spec story
     172), the active club's season actions, and the save/account menu. Advance
     Season is hidden for a past club; the labelled undo shows while the club's
     snapshot exists (ADR 0004 §6). The club switcher and account button come
     with their tickets (21 and 30). Squad statistics have their own screen
     beside the squad (ADR 0018). -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import ThemeSwitch from '#lib/design-system/ThemeSwitch.svelte'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import AdvanceSeasonDialog from '#lib/season/AdvanceSeasonDialog.svelte'
  import UndoAdvanceDialog from '#lib/season/UndoAdvanceDialog.svelte'

  let { save, pathname }: { save: ActiveSave; pathname: string } = $props()

  const screens = [
    { href: resolve('/(app)'), label: 'Depth chart' },
    { href: resolve('/(app)/squad'), label: 'Squad' },
    { href: resolve('/(app)/statistics'), label: 'Statistics' },
    { href: resolve('/(app)/transfers'), label: 'Transfers' },
    { href: resolve('/(app)/budget'), label: 'Budget' },
    { href: resolve('/(app)/import'), label: 'Import' },
  ]

  const context = $derived(
    [save.activeClub?.name, save.activeSeason?.label]
      .filter((part) => part !== undefined)
      .join(' · '),
  )
</script>

<header class="header">
  <p class="context">{context}</p>
  <div class="season-actions" data-theme="dark">
    {#if save.activeClub && save.activeClub.tenure_end === null}
      <AdvanceSeasonDialog {save} />
    {/if}
    <UndoAdvanceDialog {save} />
  </div>
  <nav aria-label="Screens">
    <ul>
      {#each screens as screen (screen.href)}
        <li>
          <a href={screen.href} aria-current={pathname === screen.href ? 'page' : undefined}>
            {screen.label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
  {#if save.saving === 'saving'}
    <p class="saving" role="status">Saving…</p>
  {:else if save.saving === 'held'}
    <p class="saving" role="status">
      Not saved yet.
      <Button variant="outline" size="sm" onclick={() => save.retry()}>Retry</Button>
    </p>
  {/if}
  <!-- The chrome is navy in both themes, so its controls draw as dark. -->
  <div class="controls" data-theme="dark">
    <ThemeSwitch />
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button variant="outline" size="sm" {...props}>Save menu</Button>
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Group>
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a href={resolve('/(app)/settings')} {...props}>Save settings</a>
            {/snippet}
          </DropdownMenu.Item>
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a href={resolve('/new')} {...props}>New save</a>
            {/snippet}
          </DropdownMenu.Item>
        </DropdownMenu.Group>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </div>
</header>

<style>
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-2) var(--space-4);
    background: var(--chrome-bg);
    color: var(--chrome-text);
  }
  .context {
    font-weight: 600;
  }
  nav ul {
    display: flex;
    gap: var(--space-3);
  }
  .header a {
    color: inherit;
  }
  [aria-current='page'] {
    font-weight: 600;
  }
  .season-actions,
  .controls {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .controls {
    margin-left: auto;
  }
</style>
