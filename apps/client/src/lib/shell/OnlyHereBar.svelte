<!-- The warning over a save the signed-in user keeps in this browser (ADR 0010
     §2, ADR 0026 §4). It can't be dismissed: uploading or deleting the save ends it. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { upload } from '#lib/storage/upload.svelte.ts'
</script>

{#if upload.offered}
  <!-- A region, not an alert: it is on every screen, so it shouldn't interrupt. -->
  <Alert.Root
    role="region"
    aria-label="Only in this browser"
    class="shadow-raised flex items-center justify-between gap-4 rounded-none border-x-0 border-b-0 px-4"
  >
    <Alert.Description>This save exists only in this browser.</Alert.Description>
    <Button size="sm" onclick={() => upload.ask()}>Upload</Button>
  </Alert.Root>
{/if}
