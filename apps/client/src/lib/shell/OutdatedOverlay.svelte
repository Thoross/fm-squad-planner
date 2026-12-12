<!-- A save newer than this build (ADR 0003 §4): a blocking overlay that only a
     reload clears. Escape and clicks outside don't close it, and nothing is
     dropped from the queue. -->
<script lang="ts">
  import * as AlertDialog from '@thoross/fm-squad-planner-design-system/ui/alert-dialog'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
</script>

<AlertDialog.Root open>
  <AlertDialog.Content escapeKeydownBehavior="ignore" interactOutsideBehavior="ignore">
    <AlertDialog.Header>
      <AlertDialog.Title>A newer version is open</AlertDialog.Title>
      <AlertDialog.Description>
        Your save was opened by a newer version of FM Squad Planner. Reload to continue.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <!-- A full page load of this very URL, so the newer build is fetched.
           Not an app route, so there is nothing to resolve. -->
      <Button href={location.href} data-sveltekit-reload>Reload</Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
