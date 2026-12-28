<!-- Screen routes render only once the shell is `ready`. With no save, setup
     comes first (ADR 0009 §1, §8). -->
<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import AccountSkeleton from '#lib/shell/AccountSkeleton.svelte'
  import AppHeader from '#lib/shell/AppHeader.svelte'
  import BackupNudge from '#lib/shell/BackupNudge.svelte'
  import NotSavedNotice from '#lib/shell/NotSavedNotice.svelte'
  import OnlyHereBar from '#lib/shell/OnlyHereBar.svelte'
  import RegistrationRow from '#lib/registration/RegistrationRow.svelte'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'
  import type { LayoutProps } from './$types'

  let { children }: LayoutProps = $props()

  $effect(() => {
    if (activeSave.status === 'empty') {
      void goto(resolve('/new'), { replaceState: true })
    }
  })
</script>

<!-- An outdated save keeps its screen under the blocking overlay, which the
     root layout draws (ADR 0009 §8). -->
{#if activeSave.status === 'ready' || (activeSave.status === 'outdated' && activeSave.current !== null)}
  <div class="flex min-h-dvh flex-col">
    <AppHeader save={activeSave} pathname={page.url.pathname} />
    <!-- The registration row sits directly under the header (ADR 0024 §2). -->
    <RegistrationRow registration={activeSave.registration} pathname={page.url.pathname} />
    <NotSavedNotice save={activeSave} />
    <!-- Takes focus after an upload. -->
    <main class="screen outline-none" tabindex="-1">
      {@render children()}
    </main>
    <!-- At the foot of the window, and in the flow so it never covers the page's end. -->
    <div class="sticky bottom-0 z-40 mt-auto">
      <BackupNudge save={activeSave} />
      <OnlyHereBar />
    </div>
  </div>
{:else if activeSave.status === 'checking'}
  <AccountSkeleton />
{:else}
  <p class="loading" role="status">
    <Spinner aria-hidden="true" />
    Opening your save…
  </p>
{/if}

<style>
  .screen,
  .loading {
    padding: var(--space-4);
  }
  .loading {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    color: var(--text-muted);
  }
  /* At most 1680px of content, centred, with a 16px gutter. */
  .screen {
    width: 100%;
    max-width: 1680px;
    margin-inline: auto;
    display: grid;
    gap: var(--space-2);
    align-content: start;
  }
  .screen :global(h1) {
    font-size: var(--text-xl);
    font-weight: 600;
  }
</style>
