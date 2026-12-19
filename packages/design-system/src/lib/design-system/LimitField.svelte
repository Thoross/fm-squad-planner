<!-- A registration limit: its label, a whole-number input (blank is no
     limit), and the live count beside it as a status pill. The pill leads
     with a marker icon as well as a colour: a `check` passes, a `circle-question-mark` is a maybe and is dashed, an `x` is broken and
     is red. It describes the input, so a screen reader hears the count with
     the limit. Put it inside a `Field` (the app's error wrapper) and pass the
     field's error state through. -->
<script lang="ts" module>
  /** How a limit stands: no limit set, passes, at it, broken either way, or maybe. */
  export type LimitStatus = 'unset' | 'ok' | 'at' | 'over' | 'under' | 'maybe'
</script>

<script lang="ts">
  import { Input } from '#lib/components/ui/input/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import { describedBy, type ErrorState } from './error-state.ts'
  import Icon, { type IconName } from './Icon.svelte'

  let {
    id,
    label,
    value = $bindable(null),
    count,
    status = 'unset',
    'aria-invalid': invalid,
    'aria-describedby': describedby,
  }: ErrorState & {
    id: string
    label: string
    /** The limit; `null` is no limit. */
    value?: number | null
    /** The live count in words, such as `22 counted · ok`. Omitted, nothing is shown. */
    count?: string
    status?: LimitStatus
  } = $props()

  const MARKERS: Record<LimitStatus, IconName | null> = {
    unset: null,
    ok: 'check',
    at: 'check',
    over: 'x',
    under: 'x',
    maybe: 'circle-question-mark',
  }

  const countId = $derived(`${id}-count`)
  const broken = $derived(status === 'over' || status === 'under')
</script>

<div
  data-slot="limit-field"
  class="grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[11rem_6rem_minmax(0,1fr)]"
>
  <Label for={id}>{label}</Label>
  <Input
    {id}
    type="number"
    min="0"
    step="1"
    inputmode="numeric"
    placeholder="No limit"
    class="[appearance:textfield] tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
    bind:value
    aria-invalid={invalid}
    aria-describedby={describedBy(describedby, count === undefined ? undefined : countId)}
  />
  {#if count !== undefined}
    <span
      id={countId}
      data-status={status}
      class={[
        'col-span-2 inline-flex w-fit items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-xs tabular-nums sm:col-span-1',
        status === 'unset' && 'border-transparent px-0 text-muted-foreground',
        (status === 'ok' || status === 'at') && 'border-border text-foreground',
        status === 'maybe' && 'border-dashed border-input text-foreground',
        broken && 'border-destructive font-semibold text-destructive',
      ]}
    >
      {#if MARKERS[status]}<Icon name={MARKERS[status]} size="sm" />{/if}{count}
    </span>
  {/if}
</div>
