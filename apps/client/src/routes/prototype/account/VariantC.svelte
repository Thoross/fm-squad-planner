<!-- PROTOTYPE C: a narrow centred panel. Who you are leads, each action is a
     whole-row target, and delete is set apart below the panel. -->
<script lang="ts">
  import type { Component } from 'svelte'
  import ChevronRightIcon from '@lucide/svelte/icons/chevron-right'
  import KeyRoundIcon from '@lucide/svelte/icons/key-round'
  import LogOutIcon from '@lucide/svelte/icons/log-out'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { Go } from './states.ts'

  let { email, go }: { email: string; go: Go } = $props()
</script>

{#snippet action(Icon: Component, label: string, onclick: () => void, leaves: boolean)}
  <button
    type="button"
    {onclick}
    class="flex min-h-14 w-full items-center gap-3 px-5 text-left text-base font-medium outline-none last:rounded-b-lg hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
  >
    <Icon class="size-4 text-muted-foreground" aria-hidden="true" />
    <span class="flex-1">{label}</span>
    {#if leaves}
      <ChevronRightIcon class="size-4 text-muted-foreground" aria-hidden="true" />
    {/if}
  </button>
{/snippet}

<div class="mx-auto grid w-full max-w-md gap-6 pt-4 sm:pt-10">
  <h1 class="sr-only">Account</h1>
  <div class="divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)">
    <div class="grid justify-items-center gap-3 px-5 py-8 text-center">
      <span
        class="grid size-16 place-items-center rounded-full bg-(--chrome-bg) font-heading text-xl font-semibold text-(--chrome-text)"
        aria-hidden="true"
      >
        {email.charAt(0).toUpperCase()}
      </span>
      <div class="grid gap-1">
        <p class="text-md font-semibold wrap-anywhere">{email}</p>
        <p class="text-sm text-muted-foreground">Your email can’t be changed.</p>
      </div>
    </div>
    {@render action(KeyRoundIcon, 'Change password', () => go('password'), true)}
    {@render action(LogOutIcon, 'Sign out', () => go('card'), false)}
  </div>
  <Button variant="destructive" class="justify-self-center" onclick={() => go('delete')}>
    Delete account…
  </Button>
</div>
