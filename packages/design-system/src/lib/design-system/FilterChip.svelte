<!-- An active filter above a list: its label (`Registration: Foreign`) and a
     × that removes it. The × is named for what it removes and keeps a 24px
     hit area inside the 28px chip. -->
<script lang="ts">
  import XIcon from '@lucide/svelte/icons/x'

  let { label, onremove }: { label: string; onremove: () => void } = $props()
</script>

<span
  data-slot="filter-chip"
  class="inline-flex h-7 shrink-0 items-center gap-0.5 rounded-md border border-(--border-strong) bg-selected pr-0.5 pl-2.5 text-[13px] font-medium whitespace-nowrap"
>
  {label}
  <button
    type="button"
    aria-label={`Remove ${label}`}
    class="inline-flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-(--surface-2) hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    onclick={onremove}
  >
    <XIcon class="size-3.5" aria-hidden="true" />
  </button>
</span>
