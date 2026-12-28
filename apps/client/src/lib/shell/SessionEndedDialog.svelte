<!-- *You've been signed out* (ADR 0025 §7): the session ended by itself over an
     account save, which stays on screen behind it. Only its buttons close it.
     Signing in again loses unsent changes until sc-206 keeps them. -->
<script lang="ts">
  import { goto } from '$app/navigation'
  import { resolve } from '$app/paths'
  import { page } from '$app/state'
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { session } from '#lib/auth/session.svelte.ts'
  import { importReview } from '#lib/import/import-review.svelte.ts'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { unsentText } from './sign-out.svelte.ts'

  let { save }: { save: ActiveSave } = $props()

  const showing = $derived(
    session.expired && save.mode === 'account' && save.status === 'ready' && save.current !== null,
  )
  /** How many changes *Continue* would lose, once it has been pressed. */
  let losing: number | null = $state(null)
  let again: HTMLButtonElement | null = $state(null)

  const signIn = async (): Promise<void> => {
    const reviewing = importReview.guarded
    // It has been said, so the browser needn't ask as the page goes.
    importReview.guarded = false
    await session.signIn(page.url.pathname)
    if (session.signInFailed) {
      importReview.guarded = reviewing
    }
  }

  const carryOn = async (): Promise<void> => {
    if (losing === null && save.unsent > 0) {
      losing = save.unsent
      again?.focus()
      return
    }
    importReview.guarded = false
    // First, since an account page left with no save open goes to sign-in.
    await goto(resolve('/(app)'))
    await save.continueWithoutAccount()
  }
</script>

<AlertDialog.Root bind:open={() => showing, () => {}}>
  {#if showing}
    <AlertDialog.Content
      class="wrap-anywhere"
      escapeKeydownBehavior="ignore"
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => {
        event.preventDefault()
        again?.focus()
      }}
    >
      <AlertDialog.Header>
        {#if losing === null}
          <AlertDialog.Title>You’ve been signed out</AlertDialog.Title>
          <AlertDialog.Description>
            {`Sign in again to carry on with “${save.current?.document.save.name}”.`}
            {#if importReview.guarded}
              The import you were reviewing won’t be kept. You’ll need to add it again.
            {/if}
          </AlertDialog.Description>
        {:else}
          <AlertDialog.Title>Continue without your changes?</AlertDialog.Title>
          <AlertDialog.Description>{unsentText(losing)}</AlertDialog.Description>
        {/if}
      </AlertDialog.Header>
      <AlertDialog.Footer>
        <AlertDialog.Action variant={losing === null ? 'outline' : 'destructive'} onclick={carryOn}>
          {losing === null ? 'Continue without an account' : 'Continue anyway'}
        </AlertDialog.Action>
        <AlertDialog.Action bind:ref={again} onclick={signIn}>Sign in again</AlertDialog.Action>
      </AlertDialog.Footer>
    </AlertDialog.Content>
  {/if}
</AlertDialog.Root>
