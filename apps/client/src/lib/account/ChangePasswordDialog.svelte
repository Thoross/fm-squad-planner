<!-- *Change password…* (ADR 0026 §6): what is about to happen, before anything
     is called. Kinde takes the new password at its own sign-in. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { session } from '#lib/auth/session.svelte.ts'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { startPasswordChange } from './api.ts'

  let { save, returnTo, onclose }: { save: ActiveSave; returnTo: string; onclose: () => void } =
    $props()

  let step: 'asking' | 'opening' | 'failed' | 'limited' = $state('asking')
  // The count isn't state of its own: it moves as `saving` does.
  const unsent = $derived(save.saving === 'idle' ? 0 : save.unsent)

  const change = async (): Promise<void> => {
    step = 'opening'
    const outcome = await startPasswordChange()
    if (outcome === 'expired') {
      onclose()
      return
    }
    if (outcome !== 'started') {
      step = outcome
      return
    }
    // The page goes with it, so the dialog says *Opening…* until then.
    await session.signInForNewPassword(returnTo)
    if (session.signInFailed) {
      session.signInFailed = false
      step = 'failed'
    }
  }
</script>

<!-- Back from Kinde can bring this page back as it was left. -->
<svelte:window onpageshow={(event) => event.persisted && onclose()} />

{#snippet problem(title: string, text: string)}
  <Alert.Root variant="destructive" role="alert">
    <Alert.Title>{title}</Alert.Title>
    <Alert.Description>{text}</Alert.Description>
  </Alert.Root>
{/snippet}

<AlertDialog.Root bind:open={() => true, (open) => !open && step !== 'opening' && onclose()}>
  <AlertDialog.Content
    class="data-[size=default]:sm:max-w-md"
    escapeKeydownBehavior={step === 'opening' ? 'ignore' : 'close'}
  >
    <AlertDialog.Header>
      <AlertDialog.Title>Change your password?</AlertDialog.Title>
      <AlertDialog.Description>
        You’ll leave the planner for the sign-in page. Enter the code we email you there, then
        choose a new password. You’ll come back here signed in. If you stop partway, you’ll be asked
        to choose a new password next time you sign in.
      </AlertDialog.Description>
    </AlertDialog.Header>
    {#if unsent > 0}
      <Alert.Root>
        <Alert.Title>
          {unsent === 1 ? '1 change hasn’t been saved' : `${unsent} changes haven’t been saved`}
        </Alert.Title>
        <Alert.Description>
          {unsent === 1 ? 'It’ll be lost if you continue.' : 'They’ll be lost if you continue.'}
        </Alert.Description>
      </Alert.Root>
    {/if}
    {#if step === 'failed'}
      {@render problem('Couldn’t start the change', 'You’re still signed in. Try again.')}
    {:else if step === 'limited'}
      {@render problem('You’ve started too many password changes', 'Try again later.')}
    {/if}
    <AlertDialog.Footer>
      <AlertDialog.Cancel disabled={step === 'opening'}>Cancel</AlertDialog.Cancel>
      <AlertDialog.Action disabled={step === 'opening' || step === 'limited'} onclick={change}>
        {step === 'opening' ? 'Opening…' : 'Continue'}
      </AlertDialog.Action>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
