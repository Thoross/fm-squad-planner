<!-- The account gave no answer (ADR 0025 §5): a full page, never a silent empty
     one, which would look like a lost account. It tries again by itself when the
     browser comes back online. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { Refusal } from '#lib/save/refusal.ts'

  let {
    refusal = null,
    onretry,
    oncontinue,
  }: {
    /** Why the account refused, where it gave a reason. */
    refusal?: Refusal | null
    onretry: () => void
    oncontinue: () => void
  } = $props()
</script>

<svelte:window ononline={onretry} />

<main class="mx-auto my-12 grid max-w-xl gap-4 px-4">
  <Alert.Root>
    <Alert.Title>
      <h1 class="text-lg font-bold">{refusal?.title ?? "Can't reach your account"}</h1>
    </Alert.Title>
    <Alert.Description>
      {refusal?.text ?? 'Your saves are still in your account. Check your connection, then retry.'}
    </Alert.Description>
  </Alert.Root>
  <div class="flex flex-wrap gap-2">
    <Button onclick={onretry}>Retry</Button>
    <Button variant="outline" onclick={oncontinue}>Continue without an account</Button>
  </div>
</main>
