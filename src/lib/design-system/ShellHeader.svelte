<!-- The shell header (client ADR 0009 §12, ADR 0026): a navy band in both
     themes whose context line names the club and the active season, and the
     past-club banner when the manager has left. Its children follow, in
     order: the club switcher (journeyman saves) or nothing, the season
     actions, a ShellHeaderNav, then a ShellHeaderEnd holding the theme switch,
     the Save menu and the ShellHeaderAccount, always last. Its contents
     render dark, so the Buttons and ThemeSwitch inside draw for the band.
     Full-bleed, with its contents lined up with the page's content. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    context,
    banner,
    children,
  }: {
    /** "Club A · 2025/26". */
    context: string
    /** "You left Club A on 30/6/2027." Shown for a past club only. */
    banner?: string
    children?: Snippet
  } = $props()
</script>

<header
  data-slot="shell-header"
  class="bg-(--chrome-bg) px-[max(16px,calc((100%-1680px)/2+16px))] text-(--chrome-text)"
>
  <div
    data-theme="dark"
    class="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-2 py-2 text-(--chrome-text)"
  >
    <p class="flex flex-wrap items-baseline gap-x-2">
      <span class="font-semibold">{`${context}`}</span>
      {#if banner}<span class="text-muted-foreground italic">{`${banner}`}</span>{/if}
    </p>
    {@render children?.()}
  </div>
</header>
