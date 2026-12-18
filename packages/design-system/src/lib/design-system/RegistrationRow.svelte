<!-- The registration row under the shell header (client ADR 0029 §6): one
     RegistrationLimit per limit, then, when it is given a settingsHref, a
     Review registration link styled as a ghost button, the row's only control
     and single Tab stop. With no settingsHref it has no control. It is
     full-bleed, and its contents line up with the page's content. It wraps
     rather than scrolls. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Button } from '#lib/components/ui/button/index.ts'

  let {
    settingsHref,
    onSettings,
    children,
  }: {
    /** Where the link goes: the screen that edits the season's registration rules. None, no link. */
    settingsHref?: string
    /** Runs as the link is followed, such as opening the active season's settings. */
    onSettings?: (event: MouseEvent) => void
    children?: Snippet
  } = $props()
</script>

<div
  role="group"
  aria-label="Registration"
  data-slot="registration-row"
  class="flex flex-wrap items-center gap-2 border-b border-border bg-muted px-[max(16px,calc((100%-1680px)/2+16px))] py-2"
>
  {@render children?.()}
  {#if settingsHref}
    <Button variant="ghost" size="sm" href={settingsHref} class="ml-auto" onclick={onSettings}>
      Review registration
    </Button>
  {/if}
</div>
