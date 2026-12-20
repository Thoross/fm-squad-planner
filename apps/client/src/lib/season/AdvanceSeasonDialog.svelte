<!-- Advance Season (ADR 0004, ADR 0009 §12): the active club's season rolls
     forward. It asks for the new season's label, dates, league, wage budget
     and registration limits (design note, *Registration counter*), all
     defaulting from the previous season, so staying put is one confirmation.
     The limits fold away in an accordion (ADR 0027). It says when it replaces the one undo, and flags contracts
     that have lapsed by the new season without removing anyone. The batch is
     built over the settled save and sent as one action. The header hides it
     for a past club. -->
<script lang="ts">
  import { WAGE_PERIOD_LABELS } from '#lib/players/draft.ts'
  import { WAGE_PERIODS, type SaveBundle, type WagePeriod } from '@thoross/fm-squad-planner-shared'
  import * as Accordion from '@thoross/fm-squad-planner-design-system/ui/accordion'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import * as Dialog from '@thoross/fm-squad-planner-design-system/ui/dialog'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { DatePicker, Select } from '@thoross/fm-squad-planner-design-system'
  import MoneyInput from '#lib/save/MoneyInput.svelte'
  import { LIMITS, TOGGLES } from '#lib/registration/season-fields.ts'
  import { advanceDefaults, advanceSeason, lapsedContracts, type AdvanceInput } from './advance.ts'
  import { replaceText } from './undo.ts'
  import DialogCancelButton from '#lib/components/DialogCancelButton.svelte'
  import type { ActiveSave } from '#lib/save/active-save.svelte.ts'

  let { save }: { save: ActiveSave } = $props()

  const periods = WAGE_PERIODS.map((key) => ({ key, label: WAGE_PERIOD_LABELS[key] }))
  const NUMBER_INPUT =
    '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'

  let open = $state(false)
  /** The settled save the batch is built over, while the dialog is open. */
  // Raw, so the batch built over it is plain: the store clones it.
  let doc = $state.raw<SaveBundle | null>(null)
  /** The answers, as the form edits them. */
  let fields = $state<{ -readonly [K in keyof AdvanceInput]: AdvanceInput[K] } | null>(null)
  let league = $state('')
  let period: WagePeriod = $state('per_week')
  let refusal: readonly string[] = $state([])

  // Read only inside the form, which shows once `prepare` has set both.
  const replaces = $derived(replaceText(doc!, save.snapshot))
  const lapsed = $derived(lapsedContracts(doc!, fields!.club_id, fields!.start_date))

  async function prepare(): Promise<void> {
    const settled = await save.settledDocument()
    const defaults = advanceDefaults(settled, settled.save.active_club_id!)
    doc = settled
    fields = defaults
    league = defaults.league_name ?? ''
    period = defaults.wage_budget_period ?? 'per_week'
    refusal = []
  }

  function advance(event: SubmitEvent): void {
    event.preventDefault()
    const budget = fields!.wage_budget
    const input: AdvanceInput = {
      ...fields!,
      label: fields!.label.trim(),
      league_name: league.trim() === '' ? null : league.trim(),
      wage_budget: budget,
      wage_budget_period: budget === null ? null : period,
    }
    const result = save.commit(advanceSeason(doc!, input))
    if (result.ok) {
      open = false
      return
    }
    refusal =
      result.reason === 'invalid'
        ? result.rejections.map((r) => r.message)
        : ['Your save is reloading. Try again in a moment.']
  }
</script>

<Dialog.Root
  bind:open
  onOpenChange={(next) => {
    if (next) {
      void prepare()
    } else {
      doc = null
      fields = null
    }
  }}
>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <Button variant="outline" size="sm" {...props}>Advance Season</Button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Content class="overflow-visible sm:max-w-lg">
    <Dialog.Header>
      <Dialog.Title>Advance Season</Dialog.Title>
      <Dialog.Description>
        Start the next season. Every player’s age goes up by one.
      </Dialog.Description>
    </Dialog.Header>
    {#if fields}
      <form class="grid gap-4" onsubmit={advance}>
        <Field.Group>
          <div class="grid gap-3 sm:grid-cols-[7rem_1fr_1fr]">
            <Field.Field>
              <Field.Label for="advance-label">Season</Field.Label>
              <Input id="advance-label" required bind:value={fields.label} />
            </Field.Field>
            <Field.Field>
              <Field.Label for="advance-start">Starts</Field.Label>
              <DatePicker id="advance-start" bind:value={fields.start_date} />
            </Field.Field>
            <Field.Field>
              <Field.Label for="advance-end">Ends</Field.Label>
              <DatePicker id="advance-end" bind:value={fields.end_date} />
            </Field.Field>
          </div>
          <Field.Field>
            <Field.Label for="advance-league">League</Field.Label>
            <Input id="advance-league" bind:value={league} />
          </Field.Field>
          <div class="flex flex-wrap items-end gap-4">
            <Field.Field class="w-40">
              <Field.Label for="advance-budget">Wage budget</Field.Label>
              <MoneyInput
                id="advance-budget"
                type="number"
                min="0"
                step="1"
                currency={doc!.save.display_currency}
                bind:value={() => fields!.wage_budget, (v) => (fields!.wage_budget = v ?? null)}
              />
            </Field.Field>
            <div class="w-40">
              <Select
                id="advance-budget-period"
                label="Budget period"
                options={periods}
                required
                bind:value={() => period, (key) => (period = key as WagePeriod)}
              />
            </div>
          </div>
        </Field.Group>

        <!-- Folded away: the limits change only when the league's rules do. -->
        <Accordion.Root type="single">
          <Accordion.Item value="limits" class="border-b-0">
            <Accordion.Trigger>Registration limits</Accordion.Trigger>
            <Accordion.Content>
              <div class="mt-3 grid gap-3 sm:grid-cols-3">
                {#each LIMITS as limit (limit.field)}
                  <Field.Field>
                    <Field.Label for={`advance-${limit.field}`}>{limit.label}</Field.Label>
                    <Input
                      id={`advance-${limit.field}`}
                      type="number"
                      min="0"
                      step="1"
                      class={NUMBER_INPUT}
                      bind:value={
                        () => fields!.rules[limit.field],
                        (v) => (fields!.rules = { ...fields!.rules, [limit.field]: v ?? null })
                      }
                    />
                  </Field.Field>
                {/each}
              </div>
              <div class="mt-3 grid gap-2 sm:grid-cols-2">
                {#each TOGGLES as toggle (toggle.field)}
                  <Field.Field orientation="horizontal">
                    <Checkbox
                      id={`advance-${toggle.field}`}
                      bind:checked={
                        () => fields!.rules[toggle.field],
                        (on) => (fields!.rules = { ...fields!.rules, [toggle.field]: on })
                      }
                    />
                    <Field.Label for={`advance-${toggle.field}`}>{toggle.label}</Field.Label>
                  </Field.Field>
                {/each}
              </div>
            </Accordion.Content>
          </Accordion.Item>
        </Accordion.Root>

        {#if lapsed.length > 0}
          <p class="text-sm">
            {`Contracts lapsed by the new season: ${lapsed.map((p) => p.name).join(', ')}. They stay in the squad.`}
          </p>
        {/if}
        {#if replaces}
          <p class="text-sm font-medium">{replaces}</p>
        {/if}
        {#if refusal.length > 0}
          <div class="text-sm text-destructive" role="alert">
            {#each refusal as message (message)}
              <p>{message}</p>
            {/each}
          </div>
        {/if}

        <Dialog.Footer>
          <DialogCancelButton />
          <Button type="submit">Advance Season</Button>
        </Dialog.Footer>
      </form>
    {/if}
  </Dialog.Content>
</Dialog.Root>
