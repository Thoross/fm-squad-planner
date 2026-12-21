<!-- The one select (ADR 0005), for player, role, country, position and the
     save settings. Hand-rolled, because no headless combobox commits on Tab
     (ADR 0005 §1, ADR 0027 §1). An ARIA 1.2 combobox: the input is the control,
     the highlight is `aria-activedescendant`, and focus never leaves the input.
     Options in, a key out. -->
<script lang="ts">
  import CheckIcon from '@lucide/svelte/icons/check'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import XIcon from '@lucide/svelte/icons/x'
  import type { Snippet } from 'svelte'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { Label } from '#lib/components/ui/label/index.ts'
  import type { ErrorState } from './error-state.ts'
  import { filterOptions, fold, type SelectOption } from './select-filter.ts'

  let {
    id,
    label,
    options,
    value = $bindable(null),
    required = false,
    disabled = false,
    hideLabel = false,
    placeholder = '',
    create,
    lead,
    'aria-invalid': invalid,
    'aria-describedby': describedby,
  }: ErrorState & {
    /** The input's id. Rows' ids are built from it. */
    id: string
    label: string
    options: readonly SelectOption[]
    /** The picked option's key. */
    value?: string | null
    /** A required select has no clear button. */
    required?: boolean
    /** Out of the tab order and unchangeable; the placeholder can say why. */
    disabled?: boolean
    /** Keep the label for screen readers only, where a row already names what is picked. */
    hideLabel?: boolean
    placeholder?: string
    /** The player variant: adds the trailing Create row, which Enter or a click runs with the typed text. */
    create?: (typed: string) => void
    /** Decorative, before each option's label and the picked one's: the country variant's flag. */
    lead?: Snippet<[SelectOption]>
  } = $props()

  type Row =
    | { readonly kind: 'option'; readonly id: string; readonly option: SelectOption }
    | {
        readonly kind: 'create'
        readonly id: string
        readonly text: string
        readonly run: (typed: string) => void
      }

  let open = $state(false)
  let text = $state('')
  let highlight = $state(-1)
  let input: HTMLInputElement | null = $state(null)
  let announcement = $state('')

  // The list and its "No matches" share one popup surface under the input,
  // drawn as shadcn-svelte's popover and command list are (nova style).
  const POPUP =
    'absolute top-full right-0 left-0 z-50 mt-1 rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10'

  const listId = $derived(`${id}-listbox`)
  const selected = $derived(options.find((option) => option.key === value))
  const clearable = $derived(!required && !disabled && value !== null)

  const rows = $derived.by((): Row[] => {
    const out: Row[] = filterOptions(options, text).map((option, index) => ({
      kind: 'option',
      id: `${id}-option-${index}`,
      option,
    }))
    // Spacing typed between words is not part of a name.
    const typed = text.trim().replace(/\s+/g, ' ')
    // Shown whenever the text is not exactly an option's label, even when it
    // partly matches some (ADR 0005 §4).
    if (create && typed !== '' && !options.some((option) => fold(option.label) === fold(typed))) {
      out.push({ kind: 'create', id: `${id}-create`, text: typed, run: create })
    }
    return out
  })
  const matchCount = $derived(rows.filter((row) => row.kind === 'option').length)
  const createRow = $derived(rows.find((row) => row.kind === 'create'))
  const activeId = $derived(open ? rows[highlight]?.id : undefined)

  // A polite count, once typing pauses, and the Create row when it is there.
  $effect(() => {
    const message = open
      ? `${matchCount} ${matchCount === 1 ? 'result' : 'results'}` +
        (createRow
          ? `. Create "${createRow.text}" as a new player is available, last in the list`
          : '')
      : ''
    const timer = setTimeout(() => (announcement = message), 350)
    return () => clearTimeout(timer)
  })

  $effect(() => {
    if (activeId !== undefined) {
      document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
    }
  })

  /**
   * Something is always highlighted once open: the current value, so open
   * then Tab keeps it, or else the first option, so open then Tab picks it.
   */
  function openingHighlight(): number {
    return Math.max(
      0,
      rows.findIndex((row) => row.kind === 'option' && row.option.key === value),
    )
  }

  function openList(): void {
    if (!open) {
      open = true
      text = ''
      highlight = openingHighlight()
    }
  }

  function close(): void {
    open = false
    text = ''
    highlight = -1
  }

  function choose(key: string | null): void {
    if (key !== value) {
      value = key
    }
  }

  /** Enter or a click: an option is chosen, the Create row is run. */
  function pick(index: number): void {
    const row = rows[index]
    if (row === undefined || (row.kind === 'option' && row.option.disabled)) {
      return
    }
    close()
    if (row.kind === 'create') {
      row.run(row.text)
      return
    }
    // The picked label is left unselected, so it reads as a value, not as
    // text about to be replaced.
    choose(row.option.key)
  }

  function onkeydown(event: KeyboardEvent): void {
    if (event.isComposing) {
      return
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault()
        if (!open) {
          openList()
        } else if (event.key === 'ArrowDown') {
          highlight = Math.min(rows.length - 1, highlight + 1)
        } else {
          highlight = Math.max(0, highlight - 1)
        }
        break
      case 'Enter':
        // Never submits the form: open, it picks; closed, it does nothing
        // (ADR 0006 §4).
        event.preventDefault()
        if (open) {
          pick(highlight)
        }
        break
      case 'Escape':
        // Open, Esc is the popup's; closed, it reaches the modal.
        if (open) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
        break
      case 'Tab':
        // Tab and Shift+Tab commit the highlighted option, never the Create
        // row, and the browser moves focus on.
        if (open) {
          const row = rows[highlight]
          close()
          if (row?.kind === 'option' && !row.option.disabled) {
            choose(row.option.key)
          }
        }
        break
      case ' ':
        // Closed, Space opens the list as ↓ does; open, it is part of the
        // filter, between words.
        if (!open) {
          event.preventDefault()
          openList()
        }
        break
      default:
        // Closed, a typed character starts a new filter, so typing after a
        // pick never appends to the picked label shown in the input.
        if (!open && event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault()
          open = true
          text = event.key
          highlight = 0
        }
    }
  }

  function oninput(event: Event & { currentTarget: HTMLInputElement }): void {
    open = true
    text = event.currentTarget.value
    highlight = text.trim() === '' ? openingHighlight() : 0
  }

  function clear(): void {
    choose(null)
    input?.focus()
  }
</script>

<div class="relative grid gap-2" data-slot="select">
  <!-- Field.Label's line height, so a select lines up with the inputs beside it. -->
  <Label for={id} class={['leading-snug', hideLabel && 'sr-only']}>{label}</Label>
  <div
    class="flex h-8 items-center rounded-lg border border-input bg-transparent transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:bg-input/50 has-disabled:opacity-50 max-sm:h-11 dark:bg-input/30"
  >
    {#if !open && selected && lead}
      <span class="flex pl-2.5" aria-hidden="true">{@render lead(selected)}</span>
    {/if}
    <input
      bind:this={input}
      {id}
      type="text"
      {disabled}
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      aria-autocomplete="list"
      aria-expanded={open}
      aria-controls={listId}
      aria-activedescendant={activeId}
      aria-required={required}
      aria-invalid={invalid}
      aria-describedby={describedby}
      class="h-full w-full min-w-0 bg-transparent px-2.5 text-base text-ellipsis outline-none placeholder:text-placeholder disabled:cursor-not-allowed md:text-sm"
      placeholder={open ? (selected?.label ?? placeholder) : placeholder}
      value={open ? text : (selected?.label ?? '')}
      {onkeydown}
      {oninput}
      onfocus={() => input?.select()}
      onblur={() => open && close()}
      onclick={openList}
    />
    {#if clearable}
      <Button
        variant="ghost"
        size="icon-xs"
        class="mr-0.5 text-muted-foreground"
        aria-label={`Clear ${label}`}
        onclick={clear}
      >
        <XIcon />
      </Button>
    {/if}
    <ChevronDownIcon class="mr-2 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
  </div>

  <ul
    id={listId}
    role="listbox"
    aria-label={label}
    hidden={!open}
    class={[POPUP, 'max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto p-1 empty:hidden']}
  >
    {#each rows as row, index (row.id)}
      <!-- The keys are the combobox's (aria-activedescendant); a row only
           takes the pointer, without taking focus from the input. -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <li
        id={row.id}
        role="option"
        aria-selected={index === highlight}
        aria-disabled={row.kind === 'option' && row.option.disabled ? 'true' : undefined}
        class={[
          'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm select-none aria-selected:bg-accent aria-selected:text-accent-foreground',
          row.kind === 'create' && 'mt-1 border-t border-border font-semibold text-(--accent)',
          row.kind === 'option' && row.option.disabled && 'text-muted-foreground opacity-60',
        ]}
        onpointerdown={(event) => event.preventDefault()}
        onpointermove={() => (highlight = index)}
        onclick={() => pick(index)}
      >
        {#if row.kind === 'option'}
          {#if lead}
            <span class="flex self-center" aria-hidden="true">{@render lead(row.option)}</span>
          {/if}
          <span class="truncate">{row.option.label}</span>
          <span class="ml-auto flex shrink-0 items-center gap-2">
            {#if row.option.detail}
              <span class="text-xs text-muted-foreground">{row.option.detail}</span>
            {/if}
            {#if row.option.key === value}
              <CheckIcon class="size-4" aria-hidden="true" />
            {/if}
          </span>
        {:else}
          <span>{`＋ Create "${row.text}" as a new player`}</span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if open && rows.length === 0}
    <p class={[POPUP, 'py-6 text-center text-sm']}>No matches</p>
  {/if}
  <div class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</div>
</div>
