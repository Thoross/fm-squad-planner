<!-- PROTOTYPE: the screen after the account is gone (ADR 0026 §8). -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { SAVES, type Go, type State } from './states.ts'

  let { state, go }: { state: State; go: Go } = $props()

  const back = $derived(state === 'deleted-kept' || state === 'deleted-failed')
</script>

<main class="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-4 px-4 pb-24">
  <h1 class="font-heading text-xl font-semibold text-balance">
    {state === 'deleted-both'
      ? 'Your account, its data and the save in this browser have been deleted.'
      : 'Your account and its data have been deleted.'}
  </h1>
  {#if state === 'deleted-kept'}
    <p>The save in this browser is still here.</p>
  {:else if state === 'deleted-failed'}
    <p>The save in this browser couldn’t be deleted.</p>
  {:else if state === 'deleted-files'}
    <p>You downloaded these files. Import any of them to keep planning in this browser.</p>
    <ul
      class="w-full divide-y divide-border rounded-lg border border-(--border-strong) bg-(--raised)"
      role="list"
    >
      {#each SAVES as save (save.file)}
        <li class="px-4 py-2.5 text-sm wrap-anywhere">{save.file}</li>
      {/each}
    </ul>
  {/if}
  <div class="flex flex-wrap gap-2">
    {#if state === 'deleted-failed'}
      <Button onclick={() => go('deleted-both')}>Try again</Button>
    {/if}
    <Button variant={state === 'deleted-failed' ? 'outline' : 'default'} onclick={() => go('card')}>
      {back ? 'Back to your save' : 'Continue without an account'}
    </Button>
  </div>
</main>
