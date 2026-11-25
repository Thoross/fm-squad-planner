<!-- The shell header's context line: the club, then "· 2025/26" in the muted
     colour, then the past-club banner. In a journeyman save the club is
     the club switcher: pass a ShellHeaderClubButton, inside its menu, as the
     children, and it takes the club name's place. -->
<script lang="ts">
  import type { Snippet } from 'svelte'

  let {
    club,
    season,
    banner,
    children,
  }: {
    /** "Club A". */
    club: string
    /** "2025/26". */
    season?: string
    /** "You left Club A on 30/6/2027." Shown for a past club only. */
    banner?: string
    /** The club switcher, in place of the club name. */
    children?: Snippet
  } = $props()
</script>

<div data-slot="shell-header-context" class="flex min-w-0 flex-wrap items-baseline gap-x-2">
  {#if children}
    {@render children()}
  {:else}
    <span class="truncate text-md font-semibold">{`${club}`}</span>
  {/if}
  {#if season}<span class="text-muted-foreground tabular-nums">{`· ${season}`}</span>{/if}
  {#if banner}<span class="text-muted-foreground italic">{`${banner}`}</span>{/if}
</div>
