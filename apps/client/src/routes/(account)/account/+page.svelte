<!-- `/account` (ADR 0026 §5). It needs only who is signed in: the delete dialog
     loads the saves. The layout keeps everyone else out. -->
<script lang="ts">
  import { onDestroy } from 'svelte'
  import { page } from '$app/state'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { accountDeletion } from '#lib/account/account-deletion.svelte.ts'
  import AccountPanel from '#lib/account/AccountPanel.svelte'
  import ChangePasswordDialog from '#lib/account/ChangePasswordDialog.svelte'
  import DeleteAccountDialog from '#lib/account/DeleteAccountDialog.svelte'
  import { session } from '#lib/auth/session.svelte.ts'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { signOut } from '#lib/shell/sign-out.svelte.ts'

  let changing = $state(false)

  // An ended session keeps this page behind *You've been signed out*, naming whose it was.
  let email: string | null = $state(null)
  $effect.pre(() => {
    if (session.status.kind === 'signed-in') {
      email = session.status.email
    }
  })

  // Said once: not again on the way back here.
  onDestroy(() => (session.passwordChanged = false))
</script>

<svelte:head>
  <title>Account · FM Squad Planner</title>
</svelte:head>

<div class="mx-auto grid w-full max-w-md gap-4 sm:pt-10">
  <h1 class="sr-only">Account</h1>
  {#if session.passwordChanged}
    <Alert.Root role="status">
      <Alert.Title>Password changed.</Alert.Title>
    </Alert.Root>
  {/if}
  <AccountPanel
    {email}
    onpassword={() => (changing = true)}
    onsignout={() => signOut.start(activeSave)}
    ondelete={() => accountDeletion.start(email)}
  />
</div>

<!-- A session that ends meanwhile has its own dialog. -->
{#if changing && !session.expired}
  <ChangePasswordDialog
    save={activeSave}
    returnTo={page.url.pathname}
    onclose={() => (changing = false)}
  />
{/if}
<DeleteAccountDialog />
