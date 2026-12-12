<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
</script>

<Dialog.Close>
  {#snippet child({ props })}
    <Button variant="outline" {...props}>Cancel</Button>
  {/snippet}
</Dialog.Close>
