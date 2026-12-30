<!-- PROTOTYPE A: one card, a row per action, the button at the row's end. The
     same card as `/saves`. Closest to ADR 0026 §5. -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { Go } from './states.ts'

  let { email, go }: { email: string; go: Go } = $props()
</script>

{#snippet row(title: string, text: string, label: string, onclick: () => void, danger = false)}
  <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
    <div class="grid min-w-0 flex-1 basis-56 gap-0.5">
      <h2 class="text-base font-semibold">{title}</h2>
      <p class="text-sm text-muted-foreground">{text}</p>
    </div>
    <Button variant={danger ? 'destructive' : 'outline'} {onclick}>{label}</Button>
  </div>
{/snippet}

<h1 class="mb-2 font-heading text-xl font-semibold">Account</h1>
<div
  class="max-w-160 divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)"
>
  <div class="grid gap-0.5 px-4 py-4 sm:px-6">
    <p class="text-md font-semibold wrap-anywhere">{email}</p>
    <p class="text-sm text-muted-foreground">Your email can’t be changed.</p>
  </div>
  {@render row('Password', 'You’ll change it on the sign-in page.', 'Change password', () =>
    go('password'),
  )}
  {@render row('Sign out', 'Your saves stay in your account.', 'Sign out', () => go('card'))}
  {@render row(
    'Delete account',
    'Deletes your account and every save in it.',
    'Delete account…',
    () => go('delete'),
    true,
  )}
</div>
