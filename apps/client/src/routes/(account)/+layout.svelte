<!-- Account routes render only with a session (ADR 0009 §1, ADR 0026 §1).
     Signed out, a visit goes to sign-in and back; until the session is known it
     shows a placeholder, never *not signed in*. -->
<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import AccountPanelSkeleton from '#lib/account/AccountPanelSkeleton.svelte'
  import { NO_ACCOUNTS, session } from '#lib/auth/session.svelte.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import AccountSkeleton from '#lib/shell/AccountSkeleton.svelte'
  import AppHeader from '#lib/shell/AppHeader.svelte'
  import CantReachAccount from '#lib/shell/CantReachAccount.svelte'
  import LoadingRows from '#lib/shell/LoadingRows.svelte'
  import NoSaveHeader from '#lib/shell/NoSaveHeader.svelte'
  import NotSavedNotice from '#lib/shell/NotSavedNotice.svelte'
  import { endedOver } from '#lib/shell/sign-out.svelte.ts'
  import type { LayoutProps } from './$types'

  let { children }: LayoutProps = $props()

  const status = $derived(session.status.kind)
  const onAccount = $derived(page.url.pathname === resolve('/(account)/account'))
  /** A session that then ends is not a visit signed out (ADR 0026 §1), so the page says so. */
  let signedInHere = $state(false)

  // With a save open, an ended session asks first: leaving would drop changes
  // not yet stored (ADR 0025 §7).
  $effect(() => {
    if (status === 'signed-in') {
      signedInHere = true
    } else if (
      status === 'signed-out' &&
      !(session.expired && (signedInHere || activeSave.current !== null))
    ) {
      void signIn()
    }
  })

  /** This history entry becomes the home page, so Back never returns here to bounce. */
  const signIn = async (): Promise<void> => {
    const returnTo = page.url.pathname
    await goto(resolve('/(app)'), { replaceState: true })
    await session.signIn(returnTo)
  }
</script>

{#snippet ended()}
  <Alert.Root class="max-w-160">
    <Alert.Title>Your session has ended</Alert.Title>
    <Alert.Description>
      {onAccount ? 'Sign in again to see your account.' : 'Sign in again to see your saves.'}
    </Alert.Description>
  </Alert.Root>
  <div><Button onclick={() => session.signIn(page.url.pathname)}>Sign in again</Button></div>
{/snippet}

{#snippet placeholder()}
  {#if onAccount}<AccountPanelSkeleton />{:else}<LoadingRows />{/if}
{/snippet}

{#if session.unreachable}
  <CantReachAccount onretry={() => session.retry()} oncontinue={() => goto(resolve('/(app)'))} />
{:else if activeSave.current !== null}
  <AppHeader save={activeSave} pathname={page.url.pathname} />
  <NotSavedNotice save={activeSave} />
  <!-- Takes focus after an upload. -->
  <main
    class="mx-auto grid w-full max-w-[1680px] content-start gap-4 p-4 outline-none"
    tabindex="-1"
  >
    <!-- An account save stays on screen behind *You've been signed out*. -->
    {#if status === 'signed-in' || endedOver(activeSave)}
      {@render children()}
    {:else if status === 'unavailable'}
      <p>{`${NO_ACCOUNTS}.`}</p>
    {:else if session.expired}
      {@render ended()}
    {:else}
      {@render placeholder()}
    {/if}
  </main>
{:else if status === 'signed-in' && activeSave.status === 'empty'}
  <NoSaveHeader />
  <main class="mx-auto grid w-full max-w-[1680px] content-start gap-4 p-4">
    {@render children()}
  </main>
{:else if status === 'unavailable'}
  <main class="grid justify-items-start gap-4 p-4">
    <p>{`${NO_ACCOUNTS}.`}</p>
    <Button href={resolve('/(app)')} variant="outline">Go to the planner</Button>
  </main>
{:else if session.expired && signedInHere}
  <main class="grid justify-items-start gap-4 p-4">
    {@render ended()}
    <Button href={resolve('/(app)')} variant="outline">Go to the planner</Button>
  </main>
{:else}
  <AccountSkeleton>{@render placeholder()}</AccountSkeleton>
{/if}
