<!-- Save settings: the save type, editable both ways (ADR 0009 §6), and the
     game label, each through the one select (ADR 0005). A change is one edit
     to the save row. Season settings, with the registration counter beside
     them, follow (ADR 0024 §1), then the save as a file (ADR 0017). -->
<script lang="ts">
  import { GAME_LABELS, type GameLabel, type SaveType } from '@thoross/fm-squad-planner-shared'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import SeasonSettings from '#lib/registration/SeasonSettings.svelte'
  import SaveFileSettings from '#lib/save/SaveFileSettings.svelte'
  import { SAVE_TYPE_CHOICES, SAVE_TYPE_HINTS } from '#lib/save/new-save.ts'

  const games = GAME_LABELS.map((game) => ({ key: game, label: game }))

  const save = $derived(activeSave.current?.document.save)

  // Both selects are required, so they only ever hand back one of their keys.
  function update(change: { save_type: SaveType } | { game_label: GameLabel }): void {
    activeSave.edit([{ op: 'update', entity: 'save', row: { ...save!, ...change } }])
  }
</script>

<h1 class="mb-4 text-2xl font-bold">Save settings</h1>

{#if save}
  <Card.Root class="max-w-xl">
    <Card.Content>
      <Field.Group>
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
      </Field.Group>
    </Card.Content>
  </Card.Root>
{/if}

<SeasonSettings />

{#if save}
  <SaveFileSettings />
{/if}
