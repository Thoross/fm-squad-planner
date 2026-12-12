<!-- The shell header (client ADR 0009 §12, ADR 0026): a navy band in both
     themes. Its children follow, in order: a ShellHeaderContext naming the club
     and season, a ShellHeaderNav, then a ShellHeaderEnd holding the save
     status, the season actions, the theme switch, the save menu and the
     ShellHeaderAccount, always last. One row from 768px; narrower, the nav
     drops to a second row of its own. Its contents render dark, so the
     Buttons and ThemeSwitch inside draw for the band. Full-bleed, with its
     contents lined up with the page's content. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<header
  data-slot="shell-header"
  class="bg-(--chrome-bg) px-[max(16px,calc((100%-1680px)/2+16px))] text-(--chrome-text)"
>
  <div
    data-theme="dark"
    class="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2 text-(--chrome-text)"
  >
    {@render children?.()}
  </div>
</header>
