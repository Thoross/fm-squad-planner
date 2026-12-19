<!-- Figma's Choice Cards: a legend over one radio per choice, each a card
     with its title and a one-line hint. The picked card fills with `selected`
     (Field.Label draws it). Two across from `sm`, stacked below. -->
<script lang="ts" generics="Key extends string">
  import * as Field from '#lib/components/ui/field/index.ts'
  import * as RadioGroup from '#lib/components/ui/radio-group/index.ts'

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
