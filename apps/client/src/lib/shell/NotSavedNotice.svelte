<!-- After a conflict, a refusal or a full store, the change is gone and the
     save has been reloaded (ADR 0002 §4). Says so until dismissed. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { ActiveSave, NotSaved } from '#lib/save/active-save.svelte.ts'

  let { save }: { save: ActiveSave } = $props()

  const elsewhere = 'the save was changed somewhere else, such as another tab'
  const why: Record<NotSaved, string> = {
    conflict: elsewhere,
    invalid: "it didn't pass the save's checks",
    full: "this browser's storage is full",
  }
  const fullAccount = 'your account has reached 10 MiB, the most it can hold'
  /** For changes kept from an ended session, which are always an account's. */
  const whyKept: Record<NotSaved, string> = {
    conflict: elsewhere,
    invalid: "they didn't pass the save's checks",
    full: fullAccount,
  }

  const lost = (reason: NotSaved): string => {
    if (save.notSavedKept) {
      return `Your last changes weren't saved: ${whyKept[reason]}`
    }
    const full = reason === 'full' && save.mode === 'account'
    return `Your last change wasn't saved: ${full ? fullAccount : why[reason]}`
  }
</script>

{#if save.notSaved !== null}
  <Alert.Root variant="destructive" class="rounded-none border-x-0 border-t-0">
    <Alert.Description>{`${lost(save.notSaved)}. The save has been reloaded.`}</Alert.Description>
    <Alert.Action>
      <Button variant="outline" size="sm" onclick={() => save.dismissNotSaved()}>Dismiss</Button>
    </Alert.Action>
  </Alert.Root>
{/if}
