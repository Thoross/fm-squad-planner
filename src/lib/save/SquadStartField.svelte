<!-- "How will you start the squad?" (ADR 0019 §6), as `/new` and *Take over a
     new club* both ask it: *Import from FM* or *Build it by hand*, and for
     the latter a Formation field with the ten presets and *Custom…*. `prefix`
     keeps the ids apart where two forms could share a page. -->
<script lang="ts">
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import * as RadioGroup from '@thoross/fm-squad-planner-design-system/ui/radio-group'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import { FORMATION_OPTIONS, SQUAD_START_CHOICES, type SquadStart } from './new-save.ts'

  let {
    prefix = '',
    squadStart = $bindable(),
    formation = $bindable(),
  }: { prefix?: string; squadStart: SquadStart; formation: string } = $props()
</script>

<Field.Group>
  <Field.Set>
    <Field.Legend variant="label">How will you start the squad?</Field.Legend>
    <RadioGroup.Root
      name={`${prefix}squad_start`}
      bind:value={squadStart}
      class="grid gap-2 sm:grid-cols-2"
    >
      <!-- Per-choice attributes are spread so the compiled markup has no
           branch that only its first render takes. -->
      {#each SQUAD_START_CHOICES as choice (choice.key)}
        <Field.Label {...{ for: `${prefix}squad-start-${choice.key}` }}>
          <Field.Field orientation="horizontal">
            <RadioGroup.Item
              {...{
                value: choice.key,
                id: `${prefix}squad-start-${choice.key}`,
                'aria-labelledby': `${prefix}squad-start-${choice.key}-label`,
                'aria-describedby': `${prefix}squad-start-${choice.key}-hint`,
              }}
            />
            <Field.Content>
              <Field.Title {...{ id: `${prefix}squad-start-${choice.key}-label` }}>
                {choice.label}
              </Field.Title>
              <Field.Description {...{ id: `${prefix}squad-start-${choice.key}-hint` }}>
                {choice.hint}
              </Field.Description>
            </Field.Content>
          </Field.Field>
        </Field.Label>
      {/each}
    </RadioGroup.Root>
  </Field.Set>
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
