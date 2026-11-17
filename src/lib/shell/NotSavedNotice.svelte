<!-- After a conflict, a refusal or a full store, the change is gone and the
     save has been reloaded (ADR 0002 §4). Says so until dismissed. -->
<script lang="ts">
  import type { ActiveSave, NotSaved } from '#lib/save/active-save.svelte.ts'

  let { save }: { save: ActiveSave } = $props()

  const why: Record<NotSaved, string> = {
    conflict: 'the save was changed somewhere else, such as another tab',
    invalid: "it didn't pass the save's checks",
    full: "this browser's storage is full",
  }
</script>

{#if save.notSaved !== null}
  {@const message = `Your last change wasn't saved: ${why[save.notSaved]}. The save has been reloaded.`}
  <div class="notice" role="alert">
    <p>{message}</p>
    <button type="button" onclick={() => save.dismissNotSaved()}>Dismiss</button>
  </div>
{/if}

<style>
  .notice {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    border-bottom: 1px solid var(--error);
    color: var(--error);
  }
</style>
