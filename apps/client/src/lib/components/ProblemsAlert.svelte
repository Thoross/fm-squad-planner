<script lang="ts">
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'

  let {
    title,
    problems,
    class: className,
  }: { title: string; problems: readonly string[]; class?: string } = $props()
</script>

{#if problems.length > 0}
  <Alert.Root variant="destructive" class={className}>
    <Alert.Title>{title}</Alert.Title>
    <Alert.Description>
      <ul class="list-disc pl-5">
        {#each problems as problem, index (index)}
          <li>{problem}</li>
        {/each}
      </ul>
    </Alert.Description>
  </Alert.Root>
{/if}
