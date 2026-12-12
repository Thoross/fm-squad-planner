<!-- "How will you start the squad?" (ADR 0019 §6), as `/new` and *Take over a
     new club* both ask it: *Import from FM* or *Build it by hand*, and for
     the latter a Formation field with the ten presets and *Custom…*. `prefix`
     keeps the ids apart where two forms could share a page. -->
<script lang="ts">
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import RadioChoiceField from '#lib/components/RadioChoiceField.svelte'
  import { FORMATION_OPTIONS, SQUAD_START_CHOICES, type SquadStart } from './new-save.ts'

  let {
    prefix = '',
    squadStart = $bindable(),
    formation = $bindable(),
  }: { prefix?: string; squadStart: SquadStart; formation: string } = $props()
</script>

<Field.Group>
  <RadioChoiceField
    legend="How will you start the squad?"
    name={`${prefix}squad_start`}
    id={`${prefix}squad-start`}
    choices={SQUAD_START_CHOICES}
    bind:value={squadStart}
  />
  {#if squadStart === 'by_hand'}
    <Field.Field class="sm:max-w-64">
      <Select
        id={`${prefix}formation`}
        label="Formation"
        options={FORMATION_OPTIONS}
        required
        bind:value={() => formation, (key) => (formation = key!)}
      />
    </Field.Field>
  {/if}
</Field.Group>
