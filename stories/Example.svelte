<script lang="ts">
  import type { Node } from '../design-sync/examples.ts'
  import Tree from './Tree.svelte'

  let { nodes }: { nodes: Node[] } = $props()
</script>

<div class="flex flex-col gap-3">
  {#each nodes as node, i (i)}<Tree {node} />{/each}
</div>
