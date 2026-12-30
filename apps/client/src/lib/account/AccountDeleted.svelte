<!-- The last thing a deleted account shows (ADR 0026 §8). It stands in for
     every page, and leaving it goes through Kinde's logout. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { session } from '#lib/auth/session.svelte.ts'
  import { accountDeletion, type Deleted } from './account-deletion.svelte.ts'

  let { deleted }: { deleted: Deleted } = $props()

  let leaving = $state(false)
  let heading: HTMLHeadingElement | null = $state(null)
  // The dialog that had focus is gone.
  $effect(() => heading?.focus())

  const { browser, files } = $derived(deleted)
  const back = $derived(browser === 'kept' || browser === 'failed')

  const leave = async (): Promise<void> => {
    leaving = true
    await session.signOut()
    // Still here, so it couldn't start.
    leaving = !session.signOutFailed
  }
</script>

<!-- Back from Kinde can bring this page back as it was left. -->
<svelte:window onpageshow={() => (leaving = false)} />

<svelte:head>
  <title>Account deleted · FM Squad Planner</title>
</svelte:head>

<main class="mx-auto grid w-full max-w-148 gap-4 px-4 pt-16 pb-16 sm:pt-40">
  <h1
    bind:this={heading}
    tabindex="-1"
    class="font-heading text-2xl font-bold text-balance outline-none"
  >
    {browser === 'deleted'
      ? 'Your account, its data and the save in this browser have been deleted'
      : 'Your account and its data have been deleted'}
  </h1>
  {#if browser === 'kept'}
    <p class="text-sm text-muted-foreground">The save in this browser is still here.</p>
  {:else if browser === 'deleting'}
    <p class="text-sm text-muted-foreground" role="status">Deleting the save in this browser…</p>
  {:else if browser === 'failed'}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Title>Couldn’t delete the save in this browser</Alert.Title>
      <Alert.Description>It’s still here. Try again, or go back to it.</Alert.Description>
    </Alert.Root>
  {/if}
  {#if files.length > 0}
    <p class="text-sm text-muted-foreground">
      {files.length === 1
        ? 'You downloaded this file. Import it to keep planning in this browser.'
        : 'You downloaded these files. Import any of them to keep planning in this browser.'}
    </p>
    <ul class="grid gap-1 text-sm" role="list">
      {#each files as file, index (index)}
        <li class="wrap-anywhere">{file}</li>
      {/each}
    </ul>
  {/if}
  {#if session.signOutFailed}
    <Alert.Root variant="destructive" role="alert">
      <Alert.Title>Couldn’t finish signing you out</Alert.Title>
      <Alert.Description>Check your connection, then try again.</Alert.Description>
    </Alert.Root>
  {/if}
  {#if browser !== 'deleting'}
    <div class="flex flex-wrap gap-2">
      {#if browser === 'failed'}
        <Button disabled={leaving} onclick={() => accountDeletion.deleteBrowserSave()}>
          Try again
        </Button>
      {/if}
      <Button
        variant={browser === 'failed' ? 'outline' : 'default'}
        disabled={leaving}
        onclick={leave}
      >
        {back ? 'Back to your save' : 'Continue without an account'}
      </Button>
    </div>
  {/if}
</main>
