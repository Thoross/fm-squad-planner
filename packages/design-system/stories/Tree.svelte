<!--
  Renders one example node (design-sync/examples.ts) with the real components,
  composed directly in Svelte. This is the reference the mirror is checked
  against, so it shares nothing with design-sync/runtime.
-->
<script lang="ts">
  import type { Component } from 'svelte'
  import * as lib from '#lib/index.ts'
  import type { Node } from '../design-sync/examples.ts'
  import Tree from './Tree.svelte'

  let { node }: { node: Node } = $props()

  const components = lib as unknown as Record<string, Component<Record<string, unknown>>>
</script>

{#snippet kids(children: Node[] | string)}
  {#if typeof children === 'string'}{children}{:else}{#each children as child, i (i)}<Tree
        node={child}
      />{/each}{/if}
{/snippet}

{#if typeof node === 'string'}
  {node}
{:else if 'tag' in node}
  <svelte:element this={node.tag} class={node.class}>
    {#if node.children !== undefined}{@render kids(node.children)}{/if}
  </svelte:element>
{:else}
  {@const Comp = components[node.c]}
  {#if node.children === undefined}
    <Comp {...node.props} />
  {:else}
    <Comp {...node.props}>{@render kids(node.children)}</Comp>
  {/if}
{/if}
