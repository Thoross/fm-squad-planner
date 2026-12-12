<!--
  A component's children, moved in from its placeholder. Any nested `data-fm`
  placeholder among them mounts with this point's contexts, so compound parts
  find their root as they would in a .svelte file.
-->
<script lang="ts">
  import { getAllContexts } from 'svelte'
  import { mountWithin } from './mount.ts'

  let { nodes }: { nodes: Node[] } = $props()
  const context = getAllContexts()

  function adopt(slot: HTMLElement) {
    slot.append(...nodes)
    return mountWithin(slot, context)
  }
</script>

<span data-fm-children style="display: contents" {@attach adopt}></span>
