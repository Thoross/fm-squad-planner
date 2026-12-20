<!-- One formation position on the depth chart's pitch (client ADR 0029 §1): a
     button, which the app makes part of the pitch's one Tab stop. It shows
     the slot code, its roles' short forms from 1200px wide, and the depth badge, then the
     first choice's name, flag and
     up to two tags, then their current ability and potential, their age, or
     nothing more, as `show` asks. No #2: cover
     lives in the position panel. Pressed while selected. An empty position
     is dashed and says "Nobody assigned". It fills its pitch column up
     to 240px, centred in it. -->
<script lang="ts" module>
  import type { NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import type { Rating } from '#lib/ratings/display.ts'

  /** The position's first choice, as the card shows them. */
  export interface PositionCardPlayer {
    name: string
    nation?: NationCode
    /** Registration tags; the card shows the first two. */
    tags?: readonly { text: string; meaning: string }[]
    currentAbility: Rating
    potential: Rating
    /** Whole years; null or absent while unknown. */
    age?: number | null
  }

  /** What the card shows under the name: nothing more, the ratings, or the age. */
  export type PositionCardShow = 'names' | 'ability' | 'age'
</script>

<script lang="ts">
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import { ratingDisplay } from '#lib/ratings/display.ts'
  import { cn } from '#lib/utils.ts'
  import DepthBadge, { type DepthSeverity } from './DepthBadge.svelte'
  import Flag from './Flag.svelte'
  import SlotChip, { type Band } from './SlotChip.svelte'
  import StarRow from './StarRow.svelte'
  import Tag from './Tag.svelte'

  let {
    code,
    band,
    severity = 'none',
    cover = 0,
    badgeLabel,
    roles = [],
    player,
    selected = false,
    show = 'ability',
    ref = $bindable(null),
    class: className,
    ...rest
  }: Omit<HTMLButtonAttributes, 'children'> & {
    code: string
    band: Band
    severity?: DepthSeverity
    cover?: number
    /** The badge's accessible name: every finding here, worst first. */
    badgeLabel: string
    /**
     * The position's roles, in possession then out of it, set ones only:
     * FM's short form (`OCB`) for the eye, the full name for a screen reader
     * and the tooltip. Shown from 1200px.
     */
    roles?: readonly { short: string; name: string }[]
    /** The first choice, or none while nobody is assigned. */
    player?: PositionCardPlayer
    selected?: boolean
    show?: PositionCardShow
    ref?: HTMLButtonElement | null
  } = $props()
</script>

{#snippet ratingRow(short: string, rating: Rating)}
  {@const shown = ratingDisplay(rating)}
  <span class="flex items-center gap-2">
    <span aria-hidden="true" class="w-4 text-2xs font-semibold text-muted-foreground">{short}</span>
    <StarRow halves={shown.halves} size="16" />
    <span class="sr-only">{`${shown.label}`}</span>
  </span>
{/snippet}

<button
  bind:this={ref}
  type="button"
  data-slot="position-card"
  aria-pressed={selected}
  class={cn(
    'grid w-full max-w-60 min-w-0 content-start gap-1.5 justify-self-center rounded-xl border border-input bg-background px-3.5 py-3 text-left text-foreground outline-none',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
    'aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring',
    severity === 'critical' && 'border-destructive',
    player === undefined && 'border-dashed',
    className,
  )}
  {...rest}
>
  <span class="flex items-center gap-2">
    <SlotChip {code} {band} />
    {#if roles.length > 0}
      <span
        class="hidden min-w-0 flex-1 gap-1.5 truncate text-xs font-semibold text-muted-foreground min-[1200px]:flex"
      >
        {#each roles as role, i (i)}
          {#if i > 0}<span aria-hidden="true">·</span>{/if}
          <span title={role.name}>
            <span aria-hidden="true">{`${role.short}`}</span>
            <span class="sr-only">{`${role.name}`}</span>
          </span>
        {/each}
      </span>
    {/if}
    <span class="ml-auto shrink-0"><DepthBadge {severity} {cover} label={badgeLabel} /></span>
  </span>
  {#if player}
    <span class="flex min-w-0 items-center gap-1.5">
      <span class="min-w-0 truncate text-md leading-[22px] font-semibold">{`${player.name}`}</span>
      {#if player.nation}<Flag code={player.nation} />{/if}
      {#each (player.tags ?? []).slice(0, 2) as tag (tag.text)}
        <Tag text={tag.text} meaning={tag.meaning} />
      {/each}
    </span>
    {#if show === 'ability'}
      {@render ratingRow('CA', player.currentAbility)}
      {@render ratingRow('PA', player.potential)}
    {:else if show === 'age'}
      <span class="text-sm text-muted-foreground">{`Age ${player.age ?? 'unknown'}`}</span>
    {/if}
  {:else}
    <span class="text-muted-foreground">Nobody assigned</span>
  {/if}
</button>
