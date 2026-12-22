<!-- A sign-in that didn't complete (ADR 0025 §3): a toast over whatever page the
     user came back to. It stays until dismissed, so nobody has to catch it. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { session } from '#lib/auth/session.svelte.ts'
</script>

{#if session.signInFailed}
  <div class="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-sm">
    <Alert.Root class="shadow-raised flex items-center justify-between gap-4">
      <Alert.Description>Sign-in didn't complete.</Alert.Description>
      <Button variant="outline" size="sm" onclick={() => (session.signInFailed = false)}>
        Dismiss
      </Button>
    </Alert.Root>
  </div>
{/if}
