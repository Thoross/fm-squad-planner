<!-- The shell header (ADR 0009 §12): a context line that always names the club
     and the active season, screen navigation, the theme switch (spec story
     172), and the save/account menu. The club switcher, season actions and
     account button come with their tickets (21, 20 and 30). -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import ThemeSwitch from '#lib/design-system/ThemeSwitch.svelte'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'

  let { save, pathname }: { save: ActiveSave; pathname: string } = $props()

  const screens = [
    { href: resolve('/(app)'), label: 'Depth chart' },
    { href: resolve('/(app)/squad'), label: 'Squad' },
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
      <button type="button" onclick={() => save.retry()}>Retry</button>
    </p>
  {/if}
  <div class="theme-switch"><ThemeSwitch /></div>
  <button type="button" class="menu-button" popovertarget="save-menu">Save menu</button>
  <div id="save-menu" popover class="menu">
    <ul>
      <li><a href={resolve('/(app)/settings')}>Save settings</a></li>
    </ul>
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
  .header button {
    padding: var(--space-1) var(--space-2);
    border: 1px solid currentColor;
    border-radius: var(--radius-sm);
  }
  .theme-switch {
    margin-left: auto;
  }
  /* Under the menu button, at the header's right edge. */
  .menu {
    position: fixed;
    inset: auto;
    top: var(--space-7);
    right: var(--space-4);
    margin: 0;
    padding: var(--space-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
  }
  .menu a {
    color: var(--accent);
  }
</style>
