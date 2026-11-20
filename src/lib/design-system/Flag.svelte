<!-- A nation's flag (ADR 0013 §5–6). Decorative, so `alt=""`: the text beside it
     carries the meaning. The image is only asked for once the flag is on
     screen, and the observer counts clipping by a scrolling list, so opening
     the nation select fetches the flags in view and no more. -->
<script lang="ts">
  import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { flagUrl } from '#lib/nations/flags.ts'

  // Every catalogue nation has a flag, which the flags spec checks.
  let { code }: { code: NationCode } = $props()

  const src = $derived(flagUrl(code))
  let seen = $state(false)

  function whenSeen(node: HTMLElement): () => void {
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        seen = true
        observer.disconnect()
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }
</script>

<span
  {@attach whenSeen}
  class="inline-block h-[0.75em] w-[1em] shrink-0 overflow-hidden rounded-[2px] bg-muted"
  data-slot="flag"
>
  {#if seen}
    <img {src} alt="" class="block size-full" />
  {/if}
</span>
