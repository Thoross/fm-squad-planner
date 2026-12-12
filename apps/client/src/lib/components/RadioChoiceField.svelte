<script lang="ts" generics="Key extends string">
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import * as RadioGroup from '@thoross/fm-squad-planner-design-system/ui/radio-group'

  let {
    legend,
    name,
    id,
    choices,
    value = $bindable(),
  }: {
    legend: string
    name: string
    id: string
    choices: readonly { key: Key; label: string; hint: string }[]
    value: Key
  } = $props()
</script>

<Field.Set>
  <Field.Legend variant="label">{legend}</Field.Legend>
  <RadioGroup.Root {name} bind:value class="grid gap-2 sm:grid-cols-2">
    <!-- Spread per-choice attributes so the compiler uses the same path on every render. -->
    {#each choices as choice (choice.key)}
      {@const choiceId = `${id}-${choice.key}`}
      <Field.Label {...{ for: choiceId }}>
        <Field.Field orientation="horizontal">
          <RadioGroup.Item
            {...{
              value: choice.key,
              id: choiceId,
              'aria-labelledby': `${choiceId}-label`,
              'aria-describedby': `${choiceId}-hint`,
            }}
          />
          <Field.Content>
            <Field.Title {...{ id: `${choiceId}-label` }}>{choice.label}</Field.Title>
            <Field.Description {...{ id: `${choiceId}-hint` }}>{choice.hint}</Field.Description>
          </Field.Content>
        </Field.Field>
      </Field.Label>
    {/each}
  </RadioGroup.Root>
</Field.Set>
