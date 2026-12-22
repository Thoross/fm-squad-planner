<!-- Save settings: the save's name (ADR 0031 §3), then the save type, editable
     both ways (ADR 0009 §6), the game label and the display currency, each
     through the one select (ADR 0005). A change is one edit to the save row.
     Season settings (league and wage budget) follow (ADR 0024 §1), then the
     save as a file (ADR 0017).
     Registration has its own screen. -->
<script lang="ts">
  import { GAME_LABELS, type GameLabel, type SaveType } from '@thoross/fm-squad-planner-shared'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import { Select, SettingsSection } from '@thoross/fm-squad-planner-design-system'
  import FormField from '#lib/players/FormField.svelte'
  import SeasonSettings from '#lib/registration/SeasonSettings.svelte'
  import SaveFileSettings from '#lib/save/SaveFileSettings.svelte'
  import { SAVE_TYPE_CHOICES, SAVE_TYPE_HINTS } from '#lib/save/new-save.ts'
  import { currencyOptions } from '#lib/save/currency.ts'

  const games = GAME_LABELS.map((game) => ({ key: game, label: game }))

  const save = $derived(activeSave.current?.document.save)

  // The selects are required, so they only ever hand back one of their keys.
  function update(
    change:
      | { name: string }
      | { save_type: SaveType }
      | { game_label: GameLabel }
      | { display_currency: string },
  ): void {
    activeSave.edit([{ op: 'update', entity: 'save', row: { ...save!, ...change } }])
  }

  let nameErrors: readonly string[] = $state([])

  // On leaving the field, not per key: a name being retyped passes through blank.
  function rename(input: HTMLInputElement): void {
    const name = input.value.trim()
    nameErrors = name === '' ? ['A save needs a name.'] : []
    if (name !== '') {
      // An unchanged name is no edit, so it leaves the edit time alone.
      if (name !== save!.name) {
        update({ name })
      }
      // The stored name: trimmed, or the old one if a reload refused the edit.
      input.value = save!.name
    }
  }
</script>

<svelte:head>
  <title>Save settings · FM Squad Planner</title>
</svelte:head>

<h1 class="mb-6 font-heading text-xl font-semibold">Save settings</h1>

<!-- The sections share one sheet: each draws the hairline above itself, except the first. -->
<div class="max-w-5xl">
  {#if save}
    <SettingsSection
      id="save"
      title="Save"
      description="Applies to every club and season in this save."
    >
      <Field.Group class="max-w-md">
        <FormField field="name" errors={nameErrors}>
          {#snippet children(errorState)}
            <Field.Label for="save_name">Save name</Field.Label>
            <Input
              id="save_name"
              autocomplete="off"
              value={save.name}
              onchange={(event) => rename(event.currentTarget)}
              {...errorState}
            />
          {/snippet}
        </FormField>
        <Field.Field>
          <Select
            id="save_type"
            label="Save type"
            options={SAVE_TYPE_CHOICES}
            required
            bind:value={() => save.save_type, (key) => update({ save_type: key as SaveType })}
          />
          <Field.Description>{SAVE_TYPE_HINTS[save.save_type]}</Field.Description>
        </Field.Field>
        <Field.Field class="sm:max-w-40">
          <Select
            id="game_label"
            label="Game"
            options={games}
            required
            bind:value={() => save.game_label, (key) => update({ game_label: key as GameLabel })}
          />
        </Field.Field>
        <Field.Field class="sm:max-w-40">
          <Select
            id="display_currency"
            label="Currency"
            options={currencyOptions(save.display_currency)}
            required
            bind:value={() => save.display_currency, (key) => update({ display_currency: key })}
          />
          <Field.Description>
            Shown on every wage, fee and budget in this save. Amounts are never converted.
          </Field.Description>
        </Field.Field>
      </Field.Group>
    </SettingsSection>
  {/if}

  <SeasonSettings />

  {#if save}
    <SaveFileSettings />
  {/if}
</div>
