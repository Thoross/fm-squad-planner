<script lang="ts">
  // The type families, served from this origin so a reload stays off the
  // network (ticket 04).
  import '@fontsource-variable/domine'
  import '@fontsource-variable/national-park'
  import '@fontsource/nova-mono'
  import './layout.css'
  import { page } from '$app/state'
  import favicon from '#lib/assets/favicon.svg'
  import { accountDeletion } from '#lib/account/account-deletion.svelte.ts'
  import AccountDeleted from '#lib/account/AccountDeleted.svelte'
  import { session } from '#lib/auth/session.svelte.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import BlockedScreen from '#lib/shell/BlockedScreen.svelte'
  import CantReachAccount from '#lib/shell/CantReachAccount.svelte'
  import KeptChangesNotices from '#lib/shell/KeptChangesNotices.svelte'
  import OutdatedOverlay from '#lib/shell/OutdatedOverlay.svelte'
  import { pageTitle } from '#lib/shell/page-title.ts'
  import SessionEndedDialog from '#lib/shell/SessionEndedDialog.svelte'
  import SignInFailed from '#lib/shell/SignInFailed.svelte'
  import SignOutDialog from '#lib/shell/SignOutDialog.svelte'
  import Toast from '#lib/shell/Toast.svelte'
  import UploadDialog from '#lib/shell/UploadDialog.svelte'
  import { upload } from '#lib/storage/upload.svelte.ts'
  import type { LayoutProps } from './$types'

  let { children }: LayoutProps = $props()

  // The deleted account's screen stands in for every page, so its title does too.
  const title = $derived(
    accountDeletion.deleted === null
      ? pageTitle(page.route.id)
      : 'Account deleted · FM Squad Planner',
  )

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

  // A session that starts over a save only this browser has offers its upload,
  // or finishes one a closed tab left behind (ADR 0010 §§2, 5).
  $effect(() => upload.follow())

  // Unsent changes are kept as a session ends by itself, and those waiting for
  // another save are told of once their user is back (ADR 0025 §4).
  $effect(() => activeSave.followSession())
</script>

<svelte:head>
  <!-- A template literal, or Svelte adds a `?? ''` that no test can reach. -->
  <title>{`${title}`}</title>
  <link rel="icon" href={favicon} />
</svelte:head>

{#if accountDeletion.deleted !== null}
  <!-- Before the rest: the account's save closes under it. -->
  <AccountDeleted deleted={accountDeletion.deleted} />
{:else if activeSave.status === 'blocked'}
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
<UploadDialog {upload} save={activeSave} />
<SignOutDialog />
<SessionEndedDialog save={activeSave} />
<div class="fixed inset-x-4 bottom-4 z-50 mx-auto grid max-w-sm gap-2">
  <SignInFailed />
  <KeptChangesNotices save={activeSave} />
  <!-- The final screen says it itself. -->
  {#if session.signOutFailed && accountDeletion.deleted === null}
    <Toast ondismiss={() => (session.signOutFailed = false)}>
      You’re signed out here, but your account’s sign-in may still be active in this browser. To end
      it, sign in and sign out again.
    </Toast>
  {/if}
  {#if upload.uploaded !== null}
    <Toast ondismiss={() => (upload.uploaded = null)}>
      {`“${upload.uploaded}” is now on your account.`}
    </Toast>
  {/if}
</div>
