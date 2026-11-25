<!-- The shell header's screen links. The current screen is on `surface-2`,
     underlined, and `aria-current="page"`. -->
<script lang="ts">
  let {
    items,
  }: {
    items: readonly { label: string; href: string; current?: boolean }[]
  } = $props()
</script>

<nav aria-label="Screens" data-slot="shell-header-nav">
  <ul class="flex flex-wrap gap-1">
    {#each items as item (item.href)}
      <li>
        <a
          href={item.href}
          data-slot="shell-header-link"
          aria-current={item.current ? 'page' : undefined}
          class="block rounded-md px-2 py-1 text-base leading-5 font-medium text-foreground no-underline outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:bg-secondary aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-[5px]"
        >
          {`${item.label}`}
        </a>
      </li>
    {/each}
  </ul>
</nav>
