<!-- The one create form (ADR 0006, amended by ADR 0016 §7, ADR 0021 §5 and
     FA 13), which is also the player editor: the `edit` entry opens on a
     stored player and saves it back under its own id. Two columns, as Figma
     draws the player dialogs: the player, ratings, positions and status on
     the left, registration and contract in a panel on the right, with a strip
     above them summing up the player as typed. Enter saves from anywhere but a
     select; Esc and Cancel go back to the caller, which may keep the draft.
     A refused save lists what to fix at the top, puts each message under its
     field too, and focuses the first. -->
<script lang="ts">
  import type { Rejection } from '@thoross/fm-squad-planner-shared'
  import { onMount, tick } from 'svelte'
  import type { ComponentProps, Snippet } from 'svelte'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Textarea } from '@thoross/fm-squad-planner-design-system/ui/textarea'
  import {
    CurrentAbilityField,
    DatePicker,
    Flag,
    NationSelect,
    PositionsGrid,
    PotentialField,
    Select,
    StarRow,
    describedBy,
    ratingDisplay,
    submitOnEnter,
    type ErrorState,
  } from '@thoross/fm-squad-planner-design-system'
  import { formatPositions } from '#lib/positions/notation.ts'
  import type { EditResult } from '#lib/save/active-save.svelte.ts'
  import { currencyName } from '#lib/save/currency.ts'
  import MoneyInput from '#lib/save/MoneyInput.svelte'
  import { PERIOD_ABBREVIATIONS } from '#lib/wage-budget/wage-text.ts'
  import FormField from './FormField.svelte'
  import {
    AVAILABILITY_CHOICE,
    CHOICES,
    HIERARCHY_CHOICE,
    WAGE_PERIOD_LABELS,
    WAGE_PERIOD_SHORT_LABELS,
    bestPositionOptions,
    bestRoleKey,
    bestRoleOptions,
    buildPlayer,
    choose,
    fieldOf,
    firstInvalid,
    invalidFields,
    newDraft,
    setBestPosition,
    setBestRole,
    setPositions,
    type Choice,
    type Entry,
    type FieldKey,
    type PlayerDraft,
    type Prefill,
  } from './draft.ts'
  import { namesakeWarning } from './namesakes.ts'
  import type { PlayerWithPositions } from './squad.ts'

  let {
    entry,
    prefill,
    clubId,
    squad,
    currency,
    draft = $bindable(null),
    onsave,
    onback,
    footerStart,
  }: {
    /** `edit` saves under the prefilled player's id, with one Save changes. */
    entry: Entry
    /** The typed name, or for `edit` the player being edited. */
    prefill: Prefill
    clubId: string
    /**
     * Who a typed name is checked against: the club's players, or nobody for
     * `edit`, where two real namesakes would warn every time.
     */
    squad: readonly PlayerWithPositions[]
    /** The save's display currency, which the money fields show. */
    currency: string
    /**
     * Held by the caller, so Esc can keep it. A kept draft is reopened with
     * the prefilled name, when there is one.
     */
    draft?: PlayerDraft | null
    /**
     * Store the player, as one edit to the active save. `another` is true for
     * *Save and add another*, which wants a blank form next.
     */
    onsave: (added: PlayerWithPositions, another: boolean) => EditResult
    /** Esc, outside an open select, and Cancel. */
    onback: () => void
    /** At the footer's start, apart from the saves: the editor's Delete player…. */
    footerStart?: Snippet
  } = $props()

  // svelte-ignore state_referenced_locally
  draft =
    draft === null ? newDraft(prefill) : prefill.name ? { ...draft, name: prefill.name } : draft
  /** What has been entered: the draft, as the controls edit it. */
  const entered = $derived(draft!)
  /** Best role waits on positions: its roles come from their groups. */
  const noPositions = $derived(entered.positions.length === 0)

  const id = $props.id()
  /** Who is saved: the edited player, or a new one with a fresh id. */
  // svelte-ignore state_referenced_locally
  const base = {
    id: prefill.player?.player.id ?? crypto.randomUUID(),
    club_id: clubId,
    created_at: prefill.player?.player.created_at,
  }
  let rejections: readonly Rejection[] = $state([])
  /** Why a save that broke no rule was not made. */
  let refusal = $state('')
  let formElement: HTMLFormElement
  /** Set by Save and add another, which is not a submit button so Enter never presses it. */
  let addAnother = false
  let nameInput: HTMLInputElement | null = $state(null)
  /** The form has been painted. A live region that is first shown with its text isn't announced. */
  let painted = $state(false)
  const nameWarning = $derived(painted ? namesakeWarning(squad, entered.name) : '')

  /** shadcn's input as a number field, without the browser's stepper arrows. */
  const NUMBER_INPUT =
    '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  const RELOADING = 'The save is reloading. Save again in a moment.'

  /** A vocabulary select, by the field it sets. */
  const choiceOf = (field: FieldKey) => CHOICES.find((choice) => choice.field === field)!

  /** What to fix, for the list at the top: each field's messages, in Tab order. */
  const toFix = $derived(
    invalidFields(rejections)
      .filter((field) => field !== 'form')
      .flatMap((field) => errorsFor(field).map((message) => ({ field, message }))),
  )

  const bestPositions = $derived(bestPositionOptions(entered.positions))

  /** The strip's age and positions, as typed. */
  const ageAndPositions = $derived(
    `Age ${entered.age === null ? '?' : entered.age} · ${
      entered.positions.length > 0 ? formatPositions(entered.positions) : 'No positions yet'
    }`,
  )

  /** The strip's ratings: the stars as typed, or hollow with `?` while unset. */
  const UNSET = { halves: Array<'empty'>(10).fill('empty'), text: '?' }
  const currentShown = $derived(
    entered.currentAbility === null
      ? UNSET
      : ratingDisplay({
          kind: 'current_ability',
          stars: entered.currentAbility,
          scale: entered.scale,
        }),
  )
  const potentialShown = $derived(
    entered.potentialFloor === null
      ? UNSET
      : ratingDisplay({
          kind: 'potential_ability',
          floor: entered.potentialFloor,
          ceiling: entered.potentialCeiling ?? entered.potentialFloor,
        }),
  )

  /** The messages under a field, each once. */
  function errorsFor(field: FieldKey): string[] {
    const messages = rejections.filter((r) => fieldOf(r.path) === field).map((r) => r.message)
    if (field === 'form' && refusal !== '') {
      messages.push(refusal)
    }
    return [...new Set(messages)]
  }

  // On Age when the name came with the prefill, so typing carries on; on
  // Name when it didn't (ADR 0006 §7), and on Name to edit, the first field.
  onMount(() => {
    // The first callback runs before the first paint, the second after it.
    requestAnimationFrame(() => requestAnimationFrame(() => (painted = true)))
    const first =
      entered.name === '' || entry === 'edit' ? nameInput : document.getElementById(`${id}-age`)
    first?.focus()
  })

  /** The field's invalid control, or its first one. */
  function focusField(field: FieldKey) {
    const wrapper = formElement.querySelector(`[data-field="${field}"]`)!
    ;(
      wrapper.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      wrapper.querySelector<HTMLElement>(
        'input, textarea, [role="slider"], [role="gridcell"][tabindex="0"], button',
      )!
    ).focus()
  }

  async function save(event: SubmitEvent) {
    event.preventDefault()
    const built = buildPlayer(entered, base)
    // Enter, from anywhere, submits as Save player; only Save and add another
    // asks for another.
    const another = addAnother
    addAnother = false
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
    await tick()
    focusField(firstInvalid(rejections) ?? 'form')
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

{#snippet choiceSelect(choice: Choice)}
  <FormField field={choice.field} errors={errorsFor(choice.field)}>
    {#snippet children(errorState)}
      <Select
        id={`${id}-${choice.field}`}
        label={choice.label}
        options={choice.options(entered)}
        required={choice.required}
        bind:value={() => entered[choice.key], (key) => choose(entered, choice, key)}
        {...errorState}
      />
    {/snippet}
  </FormField>
{/snippet}

<!-- A whole-number input, read and written through `get`/`set` since a
     snippet can't take a bindable value. Its bounds come in `rest`. -->
{#snippet numberInput(
  inputId: string,
  get: () => number | null,
  set: (value: number | null) => void,
  errorState: ErrorState,
  rest: Record<string, string>,
)}
  <Input
    id={inputId}
    type="number"
    step="1"
    class={NUMBER_INPUT}
    bind:value={get, set}
    {...rest}
    {...errorState}
  />
{/snippet}

<!-- A whole-number amount of money, with the save's currency before it and
     `trailing` after it, if given. -->
{#snippet moneyInput(
  inputId: string,
  get: () => number | null,
  set: (value: number | null) => void,
  errorState: ErrorState,
  rest: Record<string, string>,
  trailing?: string,
)}
  <MoneyInput
    id={inputId}
    type="number"
    min="0"
    step="1"
    {currency}
    {trailing}
    bind:value={get, set}
    {...rest}
    {...errorState}
  />
{/snippet}

<!-- A group's heading in the heading face, with its muted aside. -->
{#snippet heading(title: string, aside?: string)}
  <div class="flex flex-wrap items-baseline gap-x-2">
    <h3 class="font-heading text-md">{title}</h3>
    {#if aside}<span class="text-xs text-muted-foreground">{aside}</span>{/if}
  </div>
{/snippet}

{#snippet rating(
  label: string,
  shown: { halves: ComponentProps<typeof StarRow>['halves']; text: string },
)}
  <span class="inline-flex items-center gap-1.5">
    <span class="text-xs font-medium text-muted-foreground">{label}</span>
    <StarRow halves={shown.halves} size="sm" />
    <span class="tabular-nums">{shown.text}</span>
  </span>
{/snippet}

<!-- Esc reaches the form from any control but an open select, which stops it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form bind:this={formElement} novalidate onsubmit={save} {onkeydown} class="@container grid gap-6">
  {#if toFix.length > 0}
    <Alert.Root variant="destructive" aria-labelledby="{id}-to-fix" data-testid="to-fix">
      <Alert.Title id="{id}-to-fix">
        {toFix.length === 1 ? '1 thing' : `${toFix.length} things`} to fix before saving
      </Alert.Title>
      <Alert.Description>
        <ul class="grid gap-0.5">
          {#each toFix as { field, message } (`${field}:${message}`)}
            <li>
              <button
                type="button"
                class="cursor-pointer text-left underline underline-offset-4 hover:decoration-2"
                onclick={() => focusField(field)}
              >
                {message}
              </button>
            </li>
          {/each}
        </ul>
      </Alert.Description>
    </Alert.Root>
  {/if}

  <!-- The player as typed so far, as the squad will list them. -->
  <div
    class="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
    data-testid="player-summary"
  >
    <span class="text-xs text-muted-foreground">In the squad</span>
    <span class="inline-flex items-center gap-2">
      <span class="font-medium">{entered.name.trim() || 'Unnamed player'}</span>
      {#if entered.nationality}<Flag code={entered.nationality} />{/if}
      <span class="text-muted-foreground">
        {ageAndPositions}
      </span>
    </span>
    <span class="ml-auto inline-flex flex-wrap gap-x-4">
      {@render rating('CA', currentShown)}
      {@render rating('PA', potentialShown)}
    </span>
  </div>

  <!-- Two columns only when the form, not the viewport, is wide enough: the
       player column needs about 30rem, or its position grid and the selects
       beside it run under the panel. 56rem (@4xl) is that, the panel and the
       gap, and a 5xl dialog clears it. -->
  <div class="grid items-start gap-8 @4xl:grid-cols-[minmax(0,1fr)_22.5rem]">
    <div class="grid gap-6" data-testid="player-column">
      <section class="grid gap-3">
        {@render heading('Player')}
        <div class="grid gap-4 sm:grid-cols-[3fr_2.5fr_3.5fr]">
          <FormField field="name" errors={errorsFor('name')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-name">Name</Field.Label>
              <Input
                id="{id}-name"
                bind:ref={nameInput}
                bind:value={entered.name}
                placeholder="As FM spells it"
                autocomplete="off"
                {...errorState}
                aria-describedby={describedBy(`${id}-name-warning`, errorState['aria-describedby'])}
              />
              <!-- Always here, so a screen reader hears its text change; out
                   of the layout while empty, but never `display: none`. -->
              <p
                id="{id}-name-warning"
                aria-live="polite"
                class="text-sm text-warning-edge empty:sr-only"
              >
                {nameWarning}
              </p>
            {/snippet}
          </FormField>

          <FormField field="age" errors={errorsFor('age')}>
            {#snippet children(errorState)}
              <Field.Label for="{id}-age">Age</Field.Label>
              {@render numberInput(
                `${id}-age`,
                () => entered.age,
                (value) => (entered.age = value),
                errorState,
                { placeholder: 'e.g. 19', min: '14', max: '50' },
              )}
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
        </div>
      </section>

      <section class="grid gap-3">
        {@render heading('Ratings', 'From the Coach report, as stars')}
        <!-- Current ability, then potential, on one line; neither is squeezed,
             so the row only wraps when too narrow. -->
        <div class="flex flex-wrap items-start gap-x-8 gap-y-4">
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
      </section>

      <section class="grid gap-3">
        {@render heading('Positions', 'Pick every position FM rates them natural or accomplished')}
        <!-- The selects sit under the grid, not beside it: beside it they were
             too narrow for FM's longer role names (FE 18). -->
        <div class="grid gap-4">
          <FormField field="positions" errors={errorsFor('positions')} class="w-auto">
            {#snippet children(errorState)}
              <PositionsGrid
                label="Positions"
                variant="base-positions"
                bind:value={
                  () => entered.positions, (positions) => setPositions(entered, positions)
                }
                {...errorState}
              />
            {/snippet}
          </FormField>
          <div class="grid items-start gap-4 sm:grid-cols-2">
            <!-- The bases the grid covers, so it is cleared when the set stops
                 covering it (ADR 0015 §5). With one base there is nothing to
                 choose: the draft takes it, and the select stays hidden (FE 01)
                 unless it has an error to show and take focus. -->
            {#if bestPositions.length > 1 || errorsFor('best_position').length > 0}
              <FormField field="best_position" errors={errorsFor('best_position')}>
                {#snippet children(errorState)}
                  <Select
                    id="{id}-best-position"
                    label="Best position"
                    options={bestPositions}
                    bind:value={() => entered.bestPosition, (key) => setBestPosition(entered, key)}
                    {...errorState}
                  />
                {/snippet}
              </FormField>
            {/if}

            <FormField field="best_role" errors={errorsFor('best_role')}>
              {#snippet children(errorState)}
                <!-- The roles of the groups the positions cover, as the depth
                     chart's panel offers them; a saved role none of them
                     matches stays (FE 03). -->
                <Select
                  id="{id}-best-role"
                  label="Best role"
                  options={bestRoleOptions(entered.positions, entered.bestRole)}
                  disabled={noPositions}
                  placeholder={noPositions ? 'Pick positions first' : ''}
                  bind:value={
                    () => bestRoleKey(entered.positions, entered.bestRole),
                    (key) => setBestRole(entered, key)
                  }
                  {...errorState}
                />
              {/snippet}
            </FormField>

            {@render choiceSelect(choiceOf('playing_time'))}
          </div>
        </div>
      </section>

      <section class="grid gap-3">
        {@render heading('Status & notes', 'Optional')}
        <div class="grid gap-4 sm:grid-cols-2">
          {@render choiceSelect(HIERARCHY_CHOICE)}
          {@render choiceSelect(AVAILABILITY_CHOICE)}
        </div>

        <FormField field="availability_note" errors={errorsFor('availability_note')}>
          {#snippet children(errorState)}
            <Field.Label for="{id}-availability-note">Availability note</Field.Label>
            <Input
              id="{id}-availability-note"
              bind:value={entered.availabilityNote}
              placeholder="e.g. Back from injury 14/1/2027"
              autocomplete="off"
              {...errorState}
            />
          {/snippet}
        </FormField>

        <!-- Enter in the notes is a new line, never a save. -->
        <FormField field="notes" errors={errorsFor('notes')}>
          {#snippet children(errorState)}
            <Field.Label for="{id}-notes">Notes</Field.Label>
            <Textarea
              id="{id}-notes"
              bind:value={entered.notes}
              placeholder="Notes on this player"
              {...errorState}
            />
          {/snippet}
        </FormField>
      </section>
    </div>

    <div
      class="grid gap-5 rounded-lg border border-border bg-muted/40 p-4"
      data-testid="registration-panel"
    >
      <section class="grid gap-3">
        {@render heading('Registration', 'Counts toward the squad registration limits')}
        {@render choiceSelect(choiceOf('counts_as_foreign'))}
        {@render choiceSelect(choiceOf('homegrown_status'))}
        <div class="grid grid-cols-2 gap-4">
          {@render choiceSelect(choiceOf('contract_type'))}
          {@render choiceSelect(choiceOf('ownership'))}
        </div>
      </section>

      <hr class="border-border" />

      <section class="grid gap-3">
        {@render heading('Contract', 'Optional')}
        <FormField field="contract_expiry" errors={errorsFor('contract_expiry')}>
          {#snippet children(errorState)}
            <Field.Label for="{id}-expiry">Contract expiry</Field.Label>
            <div onkeydowncapture={expiryKeydown}>
              <DatePicker id="{id}-expiry" bind:value={entered.contractExpiry} {...errorState} />
            </div>
          {/snippet}
        </FormField>

        <!-- The period is the season's for a new player, and the one FM reported,
             kept, for a stored one. -->
        <FormField field="wage" errors={errorsFor('wage')}>
          {#snippet children(errorState)}
            <Field.Label for="{id}-wage">
              {`Wage (${WAGE_PERIOD_SHORT_LABELS[entered.wagePeriod]})`}
            </Field.Label>
            {@render moneyInput(
              `${id}-wage`,
              () => entered.wage,
              (value) => (entered.wage = value),
              errorState,
              { placeholder: 'e.g. 18500' },
              PERIOD_ABBREVIATIONS[entered.wagePeriod],
            )}
            <Field.Description>
              {`In ${currencyName(currency)} ${WAGE_PERIOD_LABELS[entered.wagePeriod].toLowerCase()}. Change the currency and wage period in Settings.`}
            </Field.Description>
          {/snippet}
        </FormField>

        <!-- A range, as FM shows it; one end alone is taken as both. -->
        <FormField field="transfer_value" errors={errorsFor('transfer_value')}>
          {#snippet children(errorState)}
            <Field.Label id="{id}-value-label">Transfer value</Field.Label>
            <div class="flex items-center gap-2">
              {@render moneyInput(
                `${id}-value-low`,
                () => entered.transferValueLow,
                (value) => (entered.transferValueLow = value),
                errorState,
                { placeholder: 'From', 'aria-label': 'Transfer value from' },
              )}
              <span aria-hidden="true">–</span>
              {@render moneyInput(
                `${id}-value-high`,
                () => entered.transferValueHigh,
                (value) => (entered.transferValueHigh = value),
                errorState,
                { placeholder: 'To', 'aria-label': 'Transfer value to' },
              )}
            </div>
            <Field.Description>
              One figure is fine: FM often shows a single value.
            </Field.Description>
          {/snippet}
        </FormField>
      </section>
    </div>
  </div>

  <!-- Held at the bottom of the dialog while the form scrolls under it. -->
  <FormField
    field="form"
    errors={errorsFor('form')}
    class="sticky -bottom-6 z-10 -mx-6 -mb-6 w-auto border-t border-border bg-popover px-6 py-4 sm:-bottom-8 sm:-mx-8 sm:-mb-8 sm:px-8"
  >
    {#snippet children(errorState)}
      <div class="flex flex-wrap items-center gap-2">
        {@render footerStart?.()}
        <Button type="button" variant="ghost" class="ml-auto" onclick={onback}>Cancel</Button>
        {#if entry === 'add'}
          <!-- Signing turns one target into one player: there is no blank
               form for a second save to open. -->
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              addAnother = true
              formElement.requestSubmit()
            }}
          >
            Save and add another
          </Button>
        {/if}
        <Button type="submit" {...errorState}>
          {entry === 'edit' ? 'Save changes' : 'Save player'}
        </Button>
      </div>
    {/snippet}
  </FormField>
</form>
