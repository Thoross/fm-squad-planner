<script lang="ts">
  import { reloadBanner } from '#lib/import/reload.ts'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'

  let { reload, statementShown = $bindable(), marks, CA_PA_STATEMENT } = $props()
</script>

{#if statementShown}
  <Alert.Root role="note" class="border-l-4 border-l-(--star-gold)">
    <Alert.Description><b>About ability:</b> {CA_PA_STATEMENT}</Alert.Description>
    <Alert.Action>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Dismiss the note about ability"
        onclick={() => (statementShown = false)}
      >
        ×
      </Button>
    </Alert.Action>
  </Alert.Root>
{/if}

{#if reload !== null}
  <Alert.Root role="alert" class="border-l-4 border-l-(--accent)">
    <Alert.Description data-testid="reload-banner">
      {reloadBanner(reload.elsewhere, marks.size)}
    </Alert.Description>
  </Alert.Root>
{/if}
