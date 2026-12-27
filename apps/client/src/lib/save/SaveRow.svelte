<!-- One save on `/saves` (ADR 0031 §4): its name, then the club and season, the
     manager where the name isn't theirs, the game and the save type, then when
     it was last edited. On a phone each has a line. -->
<script lang="ts">
  import type { SaveSummary } from '@thoross/fm-squad-planner-shared'
  import type { Snippet } from 'svelte'
  import { SAVE_TYPE_LABELS } from './new-save'
  import { editedAgo } from './when'

  let {
    save,
    open,
    note,
    actions,
  }: {
    save: SaveSummary
    /** It is the save the app has open. */
    open: boolean
    note?: Snippet
    actions: Snippet
  } = $props()

  const details = $derived(
    [
      [save.club_name, save.season_label],
      [save.name === save.manager_name ? null : save.manager_name],
      [save.game_label, SAVE_TYPE_LABELS[save.save_type]],
    ]
      .map((parts) => parts.filter((part) => part !== null).join(' · '))
      .filter((line) => line !== ''),
  )
</script>

<li class="flex items-center gap-3 p-4 sm:gap-6 sm:px-6">
  <div class="grid min-w-0 flex-1 gap-0.5 wrap-anywhere text-muted-foreground">
    <p class="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-foreground">
      <span>{save.name}</span>
      {#if open}
        <span
          class="rounded-full border border-(--pill-neutral-edge) bg-(--pill-neutral-bg) px-1.5 text-xs/[18px] font-normal text-(--pill-neutral-text)"
        >
          Open now
        </span>
      {/if}
    </p>
    <p class="text-sm">
      {#each details as line, index (index)}
        <span class="max-sm:hidden">{index === 0 ? '' : ' · '}</span><span class="max-sm:block">
          {line}
        </span>
      {/each}
    </p>
    <p class="text-xs">{editedAgo(save.edited_at)}</p>
    {@render note?.()}
  </div>
  <div class="flex shrink-0 gap-2">
    {@render actions()}
  </div>
</li>
