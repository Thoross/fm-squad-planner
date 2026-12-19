<!-- The shell header's screen links. The current screen is underlined and
     `aria-current="page"`. The focus ring is the full `ring`: at 50% it falls
     under 3:1 on the band. Narrower than 768px the nav takes a row of its own
     and scrolls sideways inside it, never the page; there its links are 44px
     tall, since the scroll box would clip a hit area drawn past them. Its
     right edge fades out to show more links are off-screen; the list's end
     padding clears the fade so the last link reads fully once scrolled to the
     end. -->
<script lang="ts">
  let {
    items,
  }: {
    items: readonly { label: string; href: string; current?: boolean }[]
  } = $props()
</script>

<nav
  aria-label="Screens"
  data-slot="shell-header-nav"
  class="order-last -mx-2 basis-full overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] md:order-none md:mx-0 md:basis-auto md:[mask-image:none]"
>
  <ul class="flex gap-1 pr-8 md:pr-0">
    {#each items as item (item.href)}
      <li class="shrink-0">
        <a
          href={item.href}
          data-slot="shell-header-link"
          aria-current={item.current ? 'page' : undefined}
          class="block rounded-md px-2 py-1 text-base leading-5 font-medium whitespace-nowrap text-foreground no-underline outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:underline aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-[5px] max-md:py-3"
        >
          {`${item.label}`}
        </a>
      </li>
    {/each}
  </ul>
</nav>
