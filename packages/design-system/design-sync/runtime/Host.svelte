<!--
  Renders one design-system component for a `data-fm` placeholder. The
  placeholder's own child nodes become the component's children, through
  Children, which keeps them as real DOM so nested placeholders mount inside
  the parent's Svelte context (a RadioGroupItem needs its RadioGroup's).
-->
<script lang="ts">
  import type { Component } from 'svelte'
  import Children from './Children.svelte'

  let {
    component: Comp,
    props,
    nodes,
  }: {
    component: Component<Record<string, unknown>>
    props: Record<string, unknown>
    nodes: Node[]
  } = $props()
</script>

{#if nodes.length > 0}
  <Comp {...props}>
    <Children {nodes} />
  </Comp>
{:else}
  <Comp {...props} />
{/if}
