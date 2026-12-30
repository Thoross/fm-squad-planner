<!-- After a conflict, a refusal or a full store, the change is gone and the
     save has been reloaded (ADR 0002 §4). Says so until dismissed. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { ActiveSave, NotSaved } from '#lib/save/active-save.svelte.ts'

  let { save }: { save: ActiveSave } = $props()

  const why: Record<NotSaved, string> = {
    conflict: 'the save was changed somewhere else, such as another tab',
    invalid: "it didn't pass the save's checks",
    full: "this browser's storage is full",
  }
  const fullAccount = 'your account has reached 10 MiB, the most it can hold'
</script>

{#if save.notSaved !== null}
  {@const reason =
    save.notSaved === 'full' && save.mode === 'account' ? fullAccount : why[save.notSaved]}
  {@const message = save.notSavedKept
    ? `Your last changes weren't saved: ${reason.replace(/^it /, 'they ')}. The save has been reloaded.`
    : `Your last change wasn't saved: ${reason}. The save has been reloaded.`}
  <Alert.Root variant="destructive" class="rounded-none border-x-0 border-t-0">
    <Alert.Description>{message}</Alert.Description>
    <Alert.Action>
      <Button variant="outline" size="sm" onclick={() => save.dismissNotSaved()}>Dismiss</Button>
    </Alert.Action>
  </Alert.Root>
{/if}
