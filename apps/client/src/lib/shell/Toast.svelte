<!-- A message over whatever page is open. It stays until dismissed, so nobody
     has to catch it. The root layout stacks them, so none covers another. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'

  let { children, ondismiss }: { children: Snippet; ondismiss: () => void } = $props()
</script>

<Alert.Root class="shadow-raised flex items-center justify-between gap-4">
  <Alert.Description class="min-w-0 wrap-anywhere">{@render children()}</Alert.Description>
  <Button variant="outline" size="sm" onclick={ondismiss}>Dismiss</Button>
</Alert.Root>
