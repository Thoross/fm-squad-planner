<!-- Sign-out's wait, and its question when changes can't be stored (ADR 0010
     §6). `sign-out.svelte.ts` decides what it shows. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Spinner } from '@thoross/fm-squad-planner-design-system/ui/spinner'
  import { session } from '#lib/auth/session.svelte.ts'
  import { signOut, unsentText } from './sign-out.svelte.ts'

  const step = $derived(signOut.step)
  // A session that ends meanwhile has its own dialog.
  const showing = $derived(step.kind !== 'idle' && !session.expired)
  let stay: HTMLButtonElement | null = $state(null)

  // The question replaces the wait in an open dialog, so nothing else moves focus.
  $effect(() => stay?.focus())
</script>

<AlertDialog.Root bind:open={() => showing, (open) => !open && signOut.close()}>
  {#if showing}
    <AlertDialog.Content escapeKeydownBehavior={step.kind === 'saving' ? 'ignore' : 'close'}>
      {#if step.kind === 'unsent'}
        <AlertDialog.Header>
          <AlertDialog.Title>Sign out without saving?</AlertDialog.Title>
          <AlertDialog.Description>{unsentText(step.count)}</AlertDialog.Description>
        </AlertDialog.Header>
        <AlertDialog.Footer>
          <AlertDialog.Cancel bind:ref={stay}>Stay signed in</AlertDialog.Cancel>
          <AlertDialog.Action variant="destructive" onclick={() => signOut.leave()}>
            Sign out anyway
          </AlertDialog.Action>
        </AlertDialog.Footer>
      {:else}
        <AlertDialog.Header>
          <AlertDialog.Title>Saving your changes…</AlertDialog.Title>
          <AlertDialog.Description class="flex items-center gap-2" role="status">
            <Spinner aria-hidden="true" />
            You’ll be signed out once they’re in your account.
          </AlertDialog.Description>
        </AlertDialog.Header>
      {/if}
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>
