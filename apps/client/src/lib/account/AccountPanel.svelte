<!-- Who is signed in, and what they can do about it (ADR 0026 §5). -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import UserIcon from '@lucide/svelte/icons/user'

  let {
    email,
    onpassword,
    onsignout,
    ondelete,
  }: {
    /** `null` when the ID token has no email claim (ADR 0026 §9). */
    email: string | null
    onpassword: () => void
    onsignout: () => void
    ondelete: () => void
  } = $props()
</script>

{#snippet row(label: string, onclick: () => void)}
  <button
    type="button"
    {onclick}
    class="flex min-h-14 w-full items-center px-5 text-left text-[13px] font-medium outline-none last:rounded-b-[7px] hover:bg-(--surface-2) focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
  >
    {label}
  </button>
{/snippet}

<div class="grid gap-6">
  <div class="divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)">
    <div class="grid justify-items-center gap-3 px-5 py-8 text-center">
      <span
        class="grid size-16 place-items-center rounded-full bg-(--chrome-bg) font-heading text-2xl font-bold text-(--chrome-text)"
        aria-hidden="true"
      >
        {#if email === null}
          <UserIcon class="size-8" />
        {:else}
          {email.charAt(0).toUpperCase()}
        {/if}
      </span>
      <div class="grid gap-1">
        <p class="text-base font-semibold wrap-anywhere">{email ?? 'Signed in'}</p>
        {#if email !== null}
          <p class="text-sm text-muted-foreground">Your email can’t be changed.</p>
        {/if}
      </div>
    </div>
    {@render row('Change password…', onpassword)}
    {@render row('Sign out', onsignout)}
  </div>
  <div class="grid justify-items-center gap-3 text-center">
    <Button variant="destructive" aria-describedby="delete-account-help" onclick={ondelete}>
      Delete account…
    </Button>
    <p id="delete-account-help" class="text-xs text-muted-foreground">
      Deletes your account and every save in it.
    </p>
  </div>
</div>
