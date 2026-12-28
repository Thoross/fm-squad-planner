<!-- The shell header (ADR 0009 §12): a context line that always names the club
     and the active season, screen navigation, then the save status, the
     active club's season actions, the theme switch (spec story 172) and the
     save menu, which holds Import beside save settings. Advance
     Season is hidden for a past club, which says when the manager left it
     (§5); the labelled undo shows while the club's snapshot exists (ADR 0004
     §6). In a journeyman save a *Clubs…* button after the club and season
     opens the club switcher, ending in *Take over a new club…*; a single-club save has take over in the save menu, behind the
     dialog's confirm (§6). Built from the design system's ShellHeader, with the
     account button last (ADR 0026 §2). Squad
     statistics have their own screen beside the squad (ADR 0018). -->
<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import {
    ShellHeader,
    ShellHeaderClubButton,
    ShellHeaderContext,
    ShellHeaderEnd,
    ShellHeaderNav,
    ThemeSwitch,
  } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as DropdownMenu from '@thoross/fm-squad-planner-design-system/ui/dropdown-menu'
  import { NO_ACCOUNTS, session } from '#lib/auth/session.svelte.ts'
  import type { ActiveSave, EditResult } from '#lib/save/active-save.svelte.ts'
  import { inOneLine } from '#lib/save/refusal.ts'
  import { clubsInOrder, switchClub } from '#lib/clubs/switcher.ts'
  import { leftText } from '#lib/clubs/take-over.ts'
  import TakeOverDialog from '#lib/clubs/TakeOverDialog.svelte'
  import AccountButton from '#lib/shell/AccountButton.svelte'
  import AdvanceSeasonDialog from '#lib/season/AdvanceSeasonDialog.svelte'
  import UndoAdvanceDialog from '#lib/season/UndoAdvanceDialog.svelte'
  import { upload } from '#lib/storage/upload.svelte.ts'

  let { save, pathname }: { save: ActiveSave; pathname: string } = $props()

  const screens = [
    { href: resolve('/(app)'), label: 'Depth chart' },
    { href: resolve('/(app)/squad'), label: 'Squad' },
    { href: resolve('/(app)/registration'), label: 'Registration' },
    { href: resolve('/(app)/statistics'), label: 'Statistics' },
    { href: resolve('/(app)/transfers'), label: 'Transfers' },
    { href: resolve('/(app)/budget'), label: 'Budget' },
  ]

  // The shell renders the header only over a loaded save.
  const journeyman = $derived(save.current!.document.save.save_type === 'journeyman')
  const clubs = $derived(clubsInOrder(save.current!.document))
  const leftBanner = $derived(leftText(save.activeClub))
  // The menu's account entry (ADR 0025 §5, ADR 0026 §3): what it says when there
  // is nothing to press. Signed in, the list of saves takes its place, with
  // Upload and sign-out over a save only this browser has (ADR 0010 §2).
  // Sign-out from an account save is sc-53.
  const accountNote = $derived.by((): string | null => {
    if (session.status.kind === 'unavailable') {
      return NO_ACCOUNTS
    }
    if (session.status.kind === 'restoring') {
      return session.unreachable ? "Can't reach your account right now" : 'Checking your account…'
    }
    return null
  })
  let takingOver = $state(false)
  let switching = $state(false)
  /** Why the last switch was not made, until the next one is. */
  let switchRefused: string | null = $state(null)

  const didSwitchReject = (result: EditResult): string | null => {
    if (result.ok) {
      return null
    } else if (result.reason === 'invalid') {
      return result.rejections.map((r) => r.message).join(' ')
    }
    return 'Your save is reloading. Switch club again in a moment.'
  }

  /** The browser's save stays as it is (ADR 0010 §6). */
  const signOut = async (): Promise<void> => {
    await save.settled()
    // First, since an account page left signed out sends the visitor to sign in.
    await goto(resolve('/(app)'))
    await session.signOut()
  }

  const pickClub = (clubId: string): void => {
    switching = false
    if (clubId === save.activeClub?.id) {
      return
    }
    const result = save.edit(switchClub(save.current!.document, clubId))
    switchRefused = didSwitchReject(result)
  }
</script>

{#snippet switcher()}
  <DropdownMenu.Root bind:open={switching}>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        <ShellHeaderClubButton {...props} />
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
{/snippet}

<ShellHeader>
  <ShellHeaderContext
    club={save.activeClub?.name ?? ''}
    season={save.activeSeason?.label}
    banner={leftBanner ?? undefined}
    children={journeyman ? switcher : undefined}
  />
  {#if switchRefused}
    <!-- A row of its own, so it never wedges between the club and the nav. -->
    <p role="alert" class="order-last basis-full text-sm">{switchRefused}</p>
  {/if}
  <ShellHeaderNav
    items={screens.map((screen) => ({ ...screen, current: pathname === screen.href }))}
  />
  <ShellHeaderEnd>
    {#if save.saving === 'saving'}
      <p class="text-sm" role="status">Saving…</p>
    {:else if save.saving === 'held'}
      <p class="flex items-center gap-2 text-sm" role="status">
        {save.heldBy === null ? 'Not saved yet.' : `Not saved yet. ${inOneLine(save.heldBy)}`}
        <Button variant="outline" size="sm" onclick={() => save.retry()}>Retry</Button>
      </p>
    {/if}
    {#if save.activeClub && save.activeClub.tenure_end === null}
      <AdvanceSeasonDialog {save} />
    {/if}
    <UndoAdvanceDialog {save} />
    <ThemeSwitch />
    <!-- Opening the menu tries an unreachable auth host again (ADR 0025 §5). -->
    <DropdownMenu.Root onOpenChange={(open) => open && session.retry()}>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button variant="outline" size="sm" {...props}>
            Save menu <span aria-hidden="true">▾</span>
          </Button>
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
              <a href={resolve('/(app)/import')} {...props}>Import</a>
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
        {#if accountNote !== null}
          <DropdownMenu.Separator />
          <DropdownMenu.Label>{accountNote}</DropdownMenu.Label>
        {:else if session.status.kind === 'signed-out'}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={() => session.signIn(pathname)}>
            Sign in / sign up
          </DropdownMenu.Item>
        {:else}
          <DropdownMenu.Separator />
          <DropdownMenu.Item>
            {#snippet child({ props })}
              <a href={resolve('/(account)/saves')} {...props}>Saves</a>
            {/snippet}
          </DropdownMenu.Item>
          {#if upload.offered}
            <DropdownMenu.Item onSelect={() => upload.ask()}>Upload</DropdownMenu.Item>
            <DropdownMenu.Item onSelect={signOut}>Sign out</DropdownMenu.Item>
          {/if}
        {/if}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
    <AccountButton returnTo={pathname} />
  </ShellHeaderEnd>
</ShellHeader>
<TakeOverDialog {save} bind:open={takingOver} />
