<!-- The shell header (client ADR 0009 §12, ADR 0026): a navy band in both
     themes. Its children follow, in order: a ShellHeaderContext naming the club
     and season, a ShellHeaderNav, then a ShellHeaderEnd holding the save
     status, the season actions, the theme switch, the save menu and the
     ShellHeaderAccount, always last. One row from 768px; narrower, the nav
     drops to a second row of its own. Its contents render dark, so the
     Buttons and ThemeSwitch inside draw for the band. Full-bleed, with its
     contents lined up with the page's content. In dark mode a bottom border
     keeps the band apart from the page (1.18:1 without it). On a phone every
     button's hit area is 44px tall (9px past its 1px border, each way; the
     nav's links are 44px themselves), and the rows sit far enough apart that
     hit areas never overlap. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children?: Snippet } = $props()
</script>

<header
  data-slot="shell-header"
  class="bg-(--chrome-bg) px-[max(16px,calc((100%-1680px)/2+16px))] text-(--chrome-text) dark:border-b dark:border-(--border)"
>
  <div
    data-theme="dark"
    class="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 py-2 text-(--chrome-text) max-md:gap-y-2.5 max-md:[&_[data-slot=button]]:relative max-md:[&_[data-slot=button]]:after:absolute max-md:[&_[data-slot=button]]:after:inset-x-0 max-md:[&_[data-slot=button]]:after:-inset-y-[9px]"
  >
    {@render children?.()}
  </div>
</header>
