<!-- The browser refused persistent storage, so it may clear the save (ADR 0003
     §7): a gentle nudge to export a backup, until exported or dismissed. It
     turns up after the first write, so it floats at the foot of the window
     rather than pushing the screen down under the pointer. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'
  import { downloadFile } from '#lib/save/download.ts'

  let { save }: { save: ActiveSave } = $props()

  function exportBackup(): void {
    downloadFile(save.toFile())
    save.dismissBackupNudge()
  }
</script>

{#if save.backupNudge}
  <div class="shadow-raised fixed inset-x-0 bottom-0 z-40">
    <Alert.Root class="rounded-none border-x-0 border-b-0" aria-label="Backup">
      <Alert.Description>
        This browser may clear your save to free up space. Export a backup to keep a copy.
      </Alert.Description>
      <Alert.Action class="flex gap-2">
        <Button size="sm" onclick={exportBackup}>Export a backup</Button>
        <Button variant="outline" size="sm" onclick={() => save.dismissBackupNudge()}>
          Dismiss
        </Button>
      </Alert.Action>
    </Alert.Root>
  </div>
{/if}
