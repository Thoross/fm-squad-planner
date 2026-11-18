<!-- A date field over an ISO date (`2025-07-01`): a button that shows the date
     and opens a calendar, as shadcn-svelte's date picker does (ADR 0027).
     Label it with a <label for={id}>. The label names the button, so the date
     is read as part of its description, before any hint. An optional date
     starts as `null` and shows "Pick a date" until one is picked. -->
<script lang="ts">
  import {
    DateFormatter,
    getLocalTimeZone,
    parseDate,
    type DateValue,
  } from '@internationalized/date'
  import CalendarIcon from '@lucide/svelte/icons/calendar'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { Calendar } from '#lib/components/ui/calendar/index.ts'
  import * as Popover from '#lib/components/ui/popover/index.ts'
  import { describedBy, type ErrorState } from './error-state.ts'

  let {
    id,
    value = $bindable(),
    'aria-invalid': invalid,
    'aria-describedby': hint,
  }: ErrorState & {
    id: string
    /** The ISO date, or `null` while none is picked. */
    value: string | null
  } = $props()

  let open = $state(false)

  const formatter = new DateFormatter('en-GB', { dateStyle: 'medium' })
  const date = $derived(value === null ? undefined : parseDate(value))

  // Pressing the picked day again would clear it: keep the date instead.
  function pick(next: DateValue | undefined): void {
    if (next === undefined) {
      return
    }
    value = next.toString()
    open = false
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <Button
        variant="outline"
        {...props}
        class="w-full justify-start font-mono font-normal"
        {id}
        aria-invalid={invalid}
        aria-describedby={describedBy(`${id}-date`, hint)}
      >
        <CalendarIcon data-icon="inline-start" />
        <span {...{ id: `${id}-date` }} class={[date === undefined && 'text-muted-foreground']}
          >{date === undefined
            ? 'Pick a date'
            : formatter.format(date.toDate(getLocalTimeZone()))}</span
        >
      </Button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-auto overflow-hidden p-0" align="start">
    <Calendar type="single" captionLayout="dropdown" locale="en-GB" bind:value={() => date, pick} />
  </Popover.Content>
</Popover.Root>
