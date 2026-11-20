<!-- The shell header (ADR 0009 §12): a context line that always names the club
     and the active season, screen navigation, the theme switch (spec story
     172), the active club's season actions, and the save/account menu. Advance
     Season is hidden for a past club, which says when the manager left it
     (§5); the labelled undo shows while the club's snapshot exists (ADR 0004
     §6). A journeyman save has a club switcher ending in *Take over a new
     club…*; a single-club save has take over in the save menu, behind the
     dialog's confirm (§6). The account button comes with ticket 30. Squad
     statistics have their own screen beside the squad (ADR 0018). -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { ThemeSwitch } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as DropdownMenu from '@thoross/fm-squad-planner-design-system/ui/dropdown-menu'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { clubsInOrder, switchClub } from '#lib/clubs/switcher.ts'
  import { leftText } from '#lib/clubs/take-over.ts'
  import TakeOverDialog from '#lib/clubs/TakeOverDialog.svelte'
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

  // The shell renders the header only over a loaded save.
  const journeyman = $derived(save.current!.document.save.save_type === 'journeyman')
  const clubs = $derived(clubsInOrder(save.current!.document))
  const leftBanner = $derived(leftText(save.activeClub))
  let takingOver = $state(false)
  let switching = $state(false)
  /** Why the last switch was not made, until the next one is. */
  let switchRefused: string | null = $state(null)

  function pickClub(clubId: string): void {
    switching = false
    if (clubId === save.activeClub?.id) {
      return
    }
    const result = save.edit(switchClub(save.current!.document, clubId))
    switchRefused = result.ok
      ? null
      : result.reason === 'invalid'
        ? result.rejections.map((r) => r.message).join(' ')
        : 'Your save is reloading. Switch club again in a moment.'
  }
</script>

<header class="header">
  <p class="context">{context}</p>
  {#if leftBanner}
    <p class="left">{leftBanner}</p>
  {/if}
  {#if journeyman}
    <div data-theme="dark">
      <DropdownMenu.Root bind:open={switching}>
        <DropdownMenu.Trigger>
          {#snippet child({ props })}
            <Button variant="outline" size="sm" {...props}>Clubs</Button>
          {/snippet}
        </DropdownMenu.Trigger>
        <DropdownMenu.Content align="start">
          <DropdownMenu.RadioGroup bind:value={() => save.activeClub?.id ?? '', pickClub}>
            {#each clubs as club (club.id)}
              <DropdownMenu.RadioItem value={club.id}>{club.name}</DropdownMenu.RadioItem>
            {/each}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={() => (takingOver = true)}>
            Take over a new club…
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Root>
    </div>
    {#if switchRefused}
      <p role="alert">{switchRefused}</p>
    {/if}
  {/if}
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
          {#if !journeyman}
            <DropdownMenu.Item onSelect={() => (takingOver = true)}>
              Take over a new club…
            </DropdownMenu.Item>
          {/if}
        </DropdownMenu.Group>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </div>
</header>
<TakeOverDialog {save} bind:open={takingOver} />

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
  .left {
    font-style: italic;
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
