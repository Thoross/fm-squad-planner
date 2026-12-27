<script lang="ts">
  // The type families, served from this origin so a reload stays off the
  // network (ticket 04).
  import '@fontsource-variable/domine'
  import '@fontsource-variable/national-park'
  import '@fontsource/nova-mono'
  import './layout.css'
  import favicon from '#lib/assets/favicon.svg'
  import { session } from '#lib/auth/session.svelte.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import BlockedScreen from '#lib/shell/BlockedScreen.svelte'
  import CantReachAccount from '#lib/shell/CantReachAccount.svelte'
  import OutdatedOverlay from '#lib/shell/OutdatedOverlay.svelte'
  import SignInFailed from '#lib/shell/SignInFailed.svelte'
  import type { LayoutProps } from './$types'

  let { children }: LayoutProps = $props()

  // The shell loads the save once, for every route (ADR 0009 §2), and checks
  // it is still current whenever the tab comes back.
  $effect(() => {
    void activeSave.boot()
    return activeSave.watch()
  })

  // The session is restored beside it, never before it: a local save renders at
  // once whatever the auth host is doing (ADR 0025 §5).
  $effect(() => {
    void session.start()
    return session.watch()
  })
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
</svelte:head>

{#if activeSave.status === 'blocked'}
  <BlockedScreen />
{:else if activeSave.cantReach}
  <CantReachAccount
    refusal={activeSave.refusal}
    onretry={() => activeSave.retryAccount()}
    oncontinue={() => activeSave.continueWithoutAccount()}
  />
{:else}
  {@render children()}
{/if}
{#if activeSave.status === 'outdated'}
  <OutdatedOverlay />
{/if}
<SignInFailed />
