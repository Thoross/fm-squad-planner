<!-- *Imports as* (ADR 0016 §3): a resolved row names its target and how it got
     there, with Change. Change swaps in the one select (ADR 0005), focused and
     open; picking, Esc and leaving it collapse back and return focus to
     Change. An exception says it is undecided and offers no select, since it
     is answered only in the comparison. -->
<script lang="ts">
  import { tick } from 'svelte'
  import { Button } from '#lib/components/ui/button/index.ts'
  import Select from '#lib/design-system/Select.svelte'
  import type { SelectOption } from '#lib/design-system/select-filter.ts'
  import type { ImportsAs } from './comparison.ts'

  let {
    importsAs,
    name,
    options,
    value,
    onpick,
  }: {
    importsAs: ImportsAs
    /** The row's name, for Change's accessible name. */
    name: string
    options: readonly SelectOption[]
    /** The decision's target as a key. */
    value: string
    onpick: (key: string) => void
  } = $props()

  const id = $props.id()
  let editing = $state(false)
  let change: HTMLElement | null = $state(null)

  async function edit(): Promise<void> {
    editing = true
    await tick()
    const input = document.getElementById(`${id}-select`) as HTMLInputElement
    input.focus()
    input.click()
  }

  async function collapse(): Promise<void> {
    editing = false
    await tick()
    change?.focus()
  }

  function onkeydown(event: KeyboardEvent): void {
    // An open list takes the first Esc itself; a second one collapses.
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      void collapse()
    }
  }

  /** Leaving the select collapses it; focus moving within it doesn't. */
  function onfocusout(event: FocusEvent): void {
    editing = (event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)
  }
</script>

{#if importsAs.kind === 'undecided'}
  <p>
    <b>Imports as:</b> <i class="text-muted-foreground">Undecided — choose in the comparison</i>
  </p>
{:else if importsAs.kind === 'resolved'}
  {#if editing}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="max-w-sm" {onkeydown} {onfocusout}>
      <Select
        id={`${id}-select`}
        label="Imports as"
        {options}
        required
        bind:value={
          () => value,
          (key) => {
            // Required, so it has no clear button and never hands back null.
            onpick(key!)
            void collapse()
          }
        }
      />
    </div>
  {:else}
    <div class="flex flex-wrap items-center gap-2">
      <p>
        <b>Imports as:</b>
        <span>{importsAs.name}</span>
        <span class="text-muted-foreground">{`(${importsAs.how})`}</span>
      </p>
      <Button
        bind:ref={change}
        size="sm"
        variant="outline"
        aria-label={`Change who ${name} imports as`}
        onclick={edit}>Change</Button
      >
    </div>
  {/if}
{/if}
