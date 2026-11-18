<!-- The one create form (ADR 0006, amended by ADR 0016 §7 and ADR 0021 §5).
     An accordion of sections, every one but the contract block open, so the
     common path is one continuous Tab run from Age to Save, with Name behind
     Shift+Tab. Enter saves from anywhere but a select or a section header;
     Esc goes back to the caller, which keeps a dirty draft. Labels sit above
     their controls, and every input is the form's width. A refused save puts
     each message under its field, tied to the control as its description. -->
<script lang="ts">
  import type { Rejection } from '@thoross/fm-squad-planner-shared'
  import { onMount, tick } from 'svelte'
  import * as Accordion from '#lib/components/ui/accordion/index.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Field from '#lib/components/ui/field/index.ts'
  import { Input } from '#lib/components/ui/input/index.ts'
  import CurrentAbilityField from '#lib/design-system/CurrentAbilityField.svelte'
  import DatePicker from '#lib/design-system/DatePicker.svelte'
  import NationSelect from '#lib/design-system/NationSelect.svelte'
  import PositionsGrid from '#lib/design-system/PositionsGrid.svelte'
  import PotentialField from '#lib/design-system/PotentialField.svelte'
  import Select from '#lib/design-system/Select.svelte'
  import { submitOnEnter } from '#lib/design-system/submit-on-enter.ts'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'
  import FormField from './FormField.svelte'
  import {
    CHOICES,
    OPEN_ON_ENTRY,
    buildPlayer,
    choose,
    contractSummary,
    fieldOf,
    firstInvalid,
    newDraft,
    sectionOf,
    type Entry,
    type FieldKey,
    type PlayerDraft,
    type Prefill,
  } from './draft.ts'
  import type { PlayerWithPositions } from './squad.ts'

  let {
    entry,
    prefill,
    clubId,
    draft = $bindable(null),
    onsave,
    onback,
  }: {
    /** Only `sign` opens the block on entry (ADR 0006 §1). */
    entry: Entry
    prefill: Prefill
    clubId: string
    /**
     * Held by the caller, so Esc can keep it. A kept draft is reopened with
     * the prefilled name, when there is one.
     */
    draft?: PlayerDraft | null
    /**
     * Store the player, as one edit to the active save. `another` is true for
     * *Save and add another player*, which wants a blank form next.
     */
    onsave: (added: PlayerWithPositions, another: boolean) => EditResult
    /** Esc, outside an open select. */
    onback: () => void
  } = $props()

  // svelte-ignore state_referenced_locally
  draft =
    draft === null ? newDraft(prefill) : prefill.name ? { ...draft, name: prefill.name } : draft
  /** What has been entered: the draft, as the controls edit it. */
  const entered = $derived(draft!)

  const id = $props.id()
  /** The open accordion sections. Only `sign` opens the contract block on entry. */
  // svelte-ignore state_referenced_locally
  let open: string[] = $state(
    entry === 'sign' ? [...OPEN_ON_ENTRY, 'contract'] : [...OPEN_ON_ENTRY],
  )
  let rejections: readonly Rejection[] = $state([])
  /** Why a save that broke no rule was not made. */
  let refusal = $state('')
  let formElement: HTMLFormElement
  let nameInput: HTMLInputElement | null = $state(null)
  let age: HTMLInputElement | null = $state(null)

  /** shadcn's input as a number field, without the browser's stepper arrows. */
  const NUMBER_INPUT =
    '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  const RELOADING = 'The save is reloading. Save again in a moment.'

  /** The messages under a field, each once. */
  function errorsFor(field: FieldKey): string[] {
    const messages = rejections.filter((r) => fieldOf(r.path) === field).map((r) => r.message)
    if (field === 'form' && refusal !== '') {
      messages.push(refusal)
    }
    return [...new Set(messages)]
  }

  // On Age when the name came with the prefill, so typing carries on; on
  // Name when it didn't (ADR 0006 §7).
  onMount(() => (entered.name === '' ? nameInput : age)?.focus())

  function focusField(field: FieldKey) {
    formElement
      .querySelector(`[data-field="${field}"]`)!
      .querySelector<HTMLElement>(
        'input, [role="slider"], [role="gridcell"][tabindex="0"], button',
      )!
      .focus()
  }

  async function save(event: SubmitEvent) {
    event.preventDefault()
    const built = buildPlayer(entered, { id: crypto.randomUUID(), club_id: clubId })
    // Enter, from anywhere, submits as Save player; only the second button
    // asks for another.
    const another = (event.submitter as HTMLButtonElement | null)?.value === 'another'
    const result = built.ok ? onsave(built, another) : built
    rejections = []
    refusal = ''
    if (result.ok) {
      return
    }
    if ('rejections' in result) {
      rejections = result.rejections
    } else {
      refusal = RELOADING
    }
    const first = firstInvalid(rejections) ?? 'form'
    const section = sectionOf(first)
    if (section !== null && !open.includes(section)) {
      open = [...open, section]
    }
    await tick()
    focusField(first)
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onback()
    }
  }

  /**
   * Enter on the expiry's button saves, as it does from the other controls
   * (ADR 0006 §4), before the button would open the calendar; Space opens it.
   */
  function expiryKeydown(event: KeyboardEvent) {
    if (submitOnEnter(event)) {
      event.stopPropagation()
    }
  }
</script>

{#snippet header(title: string)}
  <!-- The section's title in the heading face and the accent colour. -->
  <span class="font-heading text-md text-(--accent)">{title}</span>
{/snippet}

<!-- Esc reaches the form from any control but an open select, which stops it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form bind:this={formElement} novalidate onsubmit={save} {onkeydown}>
  <!-- Sections that fold, several open at once. An open section lets its
       content overflow, so a select's list is not clipped at the section's
       edge (the content clips only to animate). -->
  <Accordion.Root
    type="multiple"
    bind:value={open}
    class="[&_[data-slot=accordion-content][data-state=open]]:overflow-visible"
  >
    <Accordion.Item value="details">
      <Accordion.Trigger>{@render header('Details')}</Accordion.Trigger>
      <Accordion.Content>
        <Field.Group class="gap-4 px-0.5 pt-1">
          <FormField field="name" errors={errorsFor('name')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-name">Name</Field.Label>
              <Input
                id="{id}-name"
                bind:ref={nameInput}
                bind:value={entered.name}
                autocomplete="off"
                {...errorState}
              />
            {/snippet}
          </FormField>

          <FormField field="age" errors={errorsFor('age')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-age">Age</Field.Label>
              <Input
                id="{id}-age"
                type="number"
                min="0"
                step="1"
                class={NUMBER_INPUT}
                bind:ref={age}
                bind:value={entered.age}
                {...errorState}
              />
            {/snippet}
          </FormField>

          <FormField field="nationality" errors={errorsFor('nationality')}>
            {#snippet children(errorState)}
              <NationSelect
                id="{id}-nationality"
                label="Nationality"
                bind:value={entered.nationality}
                {...errorState}
              />
            {/snippet}
          </FormField>
        </Field.Group>
      </Accordion.Content>
    </Accordion.Item>

    <Accordion.Item value="ratings">
      <Accordion.Trigger>{@render header('Ratings')}</Accordion.Trigger>
      <Accordion.Content>
        <!-- Current ability, then the potential floor and ceiling, on one line;
             neither field is squeezed, so the row only wraps when too narrow. -->
        <div class="flex flex-wrap items-start gap-x-8 gap-y-4 px-0.5 pt-1">
          <FormField
            field="current_ability"
            errors={errorsFor('current_ability')}
            class="w-auto shrink-0"
          >
            {#snippet children(errorState)}
              <CurrentAbilityField
                bind:stars={entered.currentAbility}
                bind:scale={entered.scale}
                {...errorState}
              />
            {/snippet}
          </FormField>

          <FormField field="potential" errors={errorsFor('potential')} class="w-auto shrink-0">
            {#snippet children(errorState)}
              <PotentialField
                bind:floor={entered.potentialFloor}
                bind:ceiling={entered.potentialCeiling}
                {...errorState}
              />
            {/snippet}
          </FormField>
        </div>
      </Accordion.Content>
    </Accordion.Item>

    <Accordion.Item value="positions">
      <Accordion.Trigger>{@render header('Positions')}</Accordion.Trigger>
      <Accordion.Content>
        <FormField field="positions" errors={errorsFor('positions')} class="px-0.5 pt-1">
          {#snippet children(errorState)}
            <PositionsGrid
              label="Positions"
              variant="base-positions"
              bind:value={entered.positions}
              {...errorState}
            />
          {/snippet}
        </FormField>
      </Accordion.Content>
    </Accordion.Item>

    <Accordion.Item value="contract">
      <Accordion.Trigger>{@render header('Contract & registration')}</Accordion.Trigger>
      <Accordion.Content>
        <Field.Group class="gap-4 px-0.5 pt-1">
          <!-- The block's current choices, at the top of it. -->
          <p class="text-sm font-medium text-muted-foreground">{contractSummary(entered)}</p>

          <FormField field="contract_expiry" errors={errorsFor('contract_expiry')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-expiry">Contract expiry</Field.Label>
              <div onkeydowncapture={expiryKeydown}>
                <DatePicker id="{id}-expiry" bind:value={entered.contractExpiry} {...errorState} />
              </div>
            {/snippet}
          </FormField>

          <FormField field="wage" errors={errorsFor('wage')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-wage">Wage</Field.Label>
              <Input
                id="{id}-wage"
                type="number"
                min="0"
                step="1"
                class={NUMBER_INPUT}
                bind:value={entered.wage}
                {...errorState}
              />
            {/snippet}
          </FormField>

          {#each CHOICES as choice (choice.field)}
            <FormField field={choice.field} errors={errorsFor(choice.field)}>
              {#snippet children(errorState)}
                <Select
                  id={`${id}-${choice.field}`}
                  label={choice.label}
                  options={choice.options}
                  required={choice.required}
                  bind:value={() => entered[choice.key], (key) => choose(entered, choice, key)}
                  {...errorState}
                />
              {/snippet}
            </FormField>
          {/each}
        </Field.Group>
      </Accordion.Content>
    </Accordion.Item>
  </Accordion.Root>

  <FormField field="form" errors={errorsFor('form')} class="mt-4">
    {#snippet children(errorState)}
      <div class="flex gap-2">
        <Button type="submit" class="flex-1" {...errorState}>Save player</Button>
        <Button type="submit" variant="outline" class="flex-1" value="another">
          Save and add another player
        </Button>
      </div>
    {/snippet}
  </FormField>
</form>
