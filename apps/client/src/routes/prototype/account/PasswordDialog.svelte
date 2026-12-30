<!-- PROTOTYPE: the Change password dialog (ADR 0026 §6). -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import type { Go, State } from './states.ts'

  let { state, go, later }: { state: State; go: Go; later: Go } = $props()

  const open = $derived(
    state === 'password' || (state.startsWith('password-') && state !== 'password-changed'),
  )
  const opening = $derived(state === 'password-opening')
</script>

<Dialog.Root bind:open={() => open, (next) => !next && !opening && go('card')}>
  <Dialog.Content trapFocus={false} interactOutsideBehavior="ignore" showCloseButton={false}>
    <Dialog.Header>
      <Dialog.Title>Change password</Dialog.Title>
      <Dialog.Description>
        You’ll leave the planner for the sign-in page. Confirm your current password there, then
        choose a new one. You’ll come back here signed in.
      </Dialog.Description>
    </Dialog.Header>
    <p>If you stop partway, you’ll be asked to choose a new password next time you sign in.</p>
    {#if state === 'password-failed'}
      <Alert.Root variant="destructive">
        <Alert.Title>Couldn’t start the change</Alert.Title>
        <Alert.Description>You’re still signed in — try again.</Alert.Description>
      </Alert.Root>
    {:else if state === 'password-limited'}
      <Alert.Root variant="destructive">
        <Alert.Title>You’ve started too many password changes</Alert.Title>
        <Alert.Description>Try again later.</Alert.Description>
      </Alert.Root>
    {/if}
    <Dialog.Footer>
      <Button variant="outline" disabled={opening} onclick={() => go('card')}>Cancel</Button>
      <Button
        disabled={opening || state === 'password-limited'}
        onclick={() => {
          go('password-opening')
          later('password-changed')
        }}
      >
        {opening ? 'Opening…' : 'Continue'}
      </Button>
    </Dialog.Footer>
  </Dialog.Content>
</Dialog.Root>
