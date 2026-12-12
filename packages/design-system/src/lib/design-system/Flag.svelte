<!-- A nation's flag (ADR 0013 §5–6). It names its nation (`role="img"`, with the
     name as its accessible name and title), unless it is `decorative`: Nation
     and NationSelect show the name in text, so their flags are hidden, or a
     screen reader would say it twice. In light it casts `shadow-flag`, so pale
     flags keep their edge. The image is only asked for once the flag is on
     screen, and the observer counts clipping by a scrolling list, so opening
     the nation select fetches the flags in view and no more. -->
<script lang="ts">
  import { nationOf, type NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import { flagUrl } from '#lib/nations/flags.ts'

  // Every catalogue nation has a flag, which the flags spec checks.
  let { code, decorative = false }: { code: NationCode; decorative?: boolean } = $props()

  const name = $derived(nationOf(code)?.name ?? code)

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
  class="inline-block h-[0.75em] w-[1em] shrink-0 overflow-hidden rounded-[2px] bg-muted shadow-(--shadow-flag)"
  data-slot="flag"
  role={decorative ? undefined : 'img'}
  aria-label={decorative ? undefined : name}
  aria-hidden={decorative ? 'true' : undefined}
  title={decorative ? undefined : name}
>
  {#if seen}
    <img {src} alt="" class="block size-full" />
  {/if}
</span>
