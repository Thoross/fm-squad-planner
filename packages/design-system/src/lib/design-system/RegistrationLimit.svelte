<!-- One registration limit in the RegistrationRow (client ADR 0029 §6): its
     name, a marker (a `check` passes, a `circle-question-mark` is a maybe, an `x` is broken), the count over the
     limit, a hint in words and a meter. A maybe is dashed and a broken limit
     is red, and the group's accessible name reads the whole state, so colour
     is never the only cue. A plain group: it doesn't respond to clicks. -->
<script lang="ts" module>
  /** How a limit stands; `unset` has no limit, so it shows the count alone. */
  export type RegistrationStatus = 'unset' | 'ok' | 'maybe' | 'broken'
</script>

<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte'

  let {
    name,
    count,
    unknown = 0,
    limit = null,
    minimum = false,
    status = 'unset',
    hint = '',
  }: {
    /** The short name: "Squad", "Foreign", "HG club". */
    name: string
    count: number
    /** Players who may count, whose status is unknown. */
    unknown?: number
    /** The limit; `null` is no limit. */
    limit?: number | null
    /** A minimum (HG club, HG nation) rather than a maximum. */
    minimum?: boolean
    status?: RegistrationStatus
    /** In plain words: "7 places free", "1 short", "1 unknown". */
    hint?: string
  } = $props()

  const MARKER: Record<RegistrationStatus, IconName | null> = {
    unset: null,
    ok: 'check',
    maybe: 'circle-question-mark',
    broken: 'x',
  }
  const WORD: Record<RegistrationStatus, string> = {
    unset: '',
    ok: 'Passes.',
    maybe: 'Maybe.',
    broken: 'Broken.',
  }

  const label = $derived(
    [
      `${name}: ${count}${unknown > 0 ? ` and ${unknown} unknown` : ''}${limit === null ? '' : ` of ${limit}${minimum ? ' minimum' : ''}`}.`,
      hint && `${hint}.`,
      WORD[status],
    ]
      .filter(Boolean)
      .join(' '),
  )
  const fill = $derived(limit ? Math.min(100, ((count + unknown) / limit) * 100) : 0)
</script>

<div
  role="group"
  aria-label={label}
  data-slot="registration-limit"
  data-status={status}
  class={[
    'grid min-w-[150px] flex-[0_1_180px] gap-0.5 rounded-xl border border-input bg-card px-2.5 pt-1.5 pb-2',
    status === 'maybe' && 'border-dashed',
    status === 'broken' && 'border-destructive shadow-[inset_0_0_0_1px_var(--error)]',
  ]}
>
  <div aria-hidden="true" class="contents">
    <span class="flex items-start justify-between gap-2">
      <span class="text-2xs leading-[14px] font-semibold text-muted-foreground">
        {`${name}${minimum ? ' · min' : ''}`}
      </span>
      {#if MARKER[status]}
        <Icon
          name={MARKER[status]}
          size="sm"
          class={[status === 'ok' && 'text-(--success)', status === 'broken' && 'text-destructive']}
        />
      {/if}
    </span>
    <span
      class={[
        'flex items-baseline justify-between gap-2',
        status === 'broken' && 'text-destructive',
      ]}
    >
      <span class="text-md leading-5 font-semibold tabular-nums">
        {`${count}${unknown > 0 ? `+${unknown}?` : ''}`}{#if limit !== null}<span
            class="text-xs font-normal text-muted-foreground"
          >
            {`/${limit}`}
          </span>{/if}
      </span>
      <span
        class={[
          'text-right text-xs',
          status === 'broken' ? 'text-destructive' : 'text-muted-foreground',
        ]}
      >
        {`${hint}`}
      </span>
    </span>
    {#if limit !== null}
      <span class="mt-1 block h-1 overflow-hidden rounded-full bg-secondary">
        <span
          data-slot="meter"
          class={[
            'block h-full',
            status === 'broken' && 'bg-destructive',
            status === 'maybe' &&
              'bg-[repeating-linear-gradient(90deg,var(--text)_0_4px,transparent_4px_6px)]',
            status === 'ok' && 'bg-foreground',
          ]}
          style:width={`${fill}%`}
        ></span>
      </span>
    {/if}
  </div>
</div>
