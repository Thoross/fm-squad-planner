<!-- The header's account button (ADR 0026 §2), which follows the session. While
     the boot check runs it is a blank circle, so it never says *Sign in* and
     then flips. The signed-in button does nothing yet: `/account`, where it
     goes, is ticket 35. -->
<script lang="ts">
  import { ShellHeaderAccount } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Popover from '@thoross/fm-squad-planner-design-system/ui/popover'
  import UserIcon from '@lucide/svelte/icons/user'
  import { session } from '#lib/auth/session.svelte.ts'

  let { returnTo }: { returnTo: string } = $props()

  const status = $derived(session.status)
  const unavailable = "Accounts aren't available on this site"
</script>

{#if status.kind === 'signed-out'}
  <Popover.Root>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button variant="outline" size="sm" {...props}>Sign in</Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content align="end" aria-label="Sign in">
      <Popover.Title>You're not signed in</Popover.Title>
      <Popover.Description>
        An account keeps up to 3 saves safe and opens them in any browser.
      </Popover.Description>
      <Button onclick={() => session.signUp(returnTo)}>Create an account</Button>
      <Button variant="outline" onclick={() => session.signIn(returnTo)}>I have an account</Button>
    </Popover.Content>
  </Popover.Root>
{:else if status.kind === 'signed-in'}
  {#if status.email === null}
    <!-- The ID token had no email claim (ADR 0026 §9). -->
    <Button
      variant="outline"
      size="icon-sm"
      class="rounded-full"
      aria-label="Account"
      aria-disabled="true"
    >
      <UserIcon aria-hidden="true" />
    </Button>
  {:else}
    <ShellHeaderAccount
      initials={status.email.charAt(0).toUpperCase()}
      label={`Account: ${status.email}`}
      aria-disabled="true"
    />
  {/if}
{:else if status.kind === 'unavailable'}
  <!-- aria-disabled, not disabled: it can still be hovered and focused, so its
       name can be read. -->
  <ShellHeaderAccount initials="" label={unavailable} title={unavailable} aria-disabled="true" />
{:else}
  <ShellHeaderAccount initials="" label="Checking your account" disabled />
{/if}
