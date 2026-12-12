<!-- Storage blocked at boot (ADR 0003 §5): a full-page screen, and no
     memory-only mode to fall back to. -->
<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
</script>

<main class="mx-auto my-12 max-w-xl px-4">
  <Alert.Root variant="destructive">
    <Alert.Title>
      <h1 class="text-lg font-bold">
        This browser is preventing FM Squad Planner from keeping a plan
      </h1>
    </Alert.Title>
    <Alert.Description class="flex flex-col gap-3">
      <p>
        FM Squad Planner keeps your save in this browser's site storage, and the browser is refusing
        it. Nothing you entered could be kept, so the planner won't start.
      </p>
      <p>To fix it:</p>
      <ul class="list-disc pl-5">
        <li>allow site data (cookies and site storage) for this site in the browser's settings</li>
        <li>or leave private browsing, which some browsers run without storage</li>
      </ul>
      <p>Then reload the page.</p>
    </Alert.Description>
  </Alert.Root>
</main>
