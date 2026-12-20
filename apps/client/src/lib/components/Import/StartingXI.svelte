<script lang="ts">
  import { Checkbox } from '@thoross/fm-squad-planner-design-system/ui/checkbox'
  import { Input } from '@thoross/fm-squad-planner-design-system/ui/input'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'

  let { xi, XI_INCOMPLETE, xiChoices = $bindable(), unplaced = null } = $props()
</script>

{#if xi.kind === 'none'}
  <p class="text-muted-foreground">
    Nobody in this file is marked for the starting eleven. Set a row’s Starting XI slot to place
    them.
  </p>
{:else if xi.kind === 'incomplete'}
  <p class="warn" role="status">
    {`${XI_INCOMPLETE}. It needs 11 players on 11 different slots, one of them GK. Everyone still imports.`}
  </p>
{:else}
  {@const target = xi.target}
  {#if target.kind === 'existing'}
    <p>
      {`Into ${target.formation.name}${target.active ? ', your active formation' : ''}, the formation with these eleven slots.`}
    </p>
  {:else}
    <p>No formation has these eleven slots, so the import adds one.</p>
    <div class="flex flex-wrap items-end gap-4">
      <Field.Field class="max-w-xs">
        <Field.Label for="xi-name">Formation name</Field.Label>
        <Input
          id="xi-name"
          placeholder={target.defaultName}
          bind:value={
            () => xiChoices.name ?? target.defaultName,
            (name) => (xiChoices = { ...xiChoices, name })
          }
        />
      </Field.Field>
      {#if target.offerActive}
        <Field.Field orientation="horizontal" class="w-auto">
          <Checkbox
            id="xi-active"
            checked={xiChoices.makeActive}
            onCheckedChange={(makeActive) => (xiChoices = { ...xiChoices, makeActive })}
          />
          <Field.Label for="xi-active">Make this the active formation</Field.Label>
        </Field.Field>
      {:else}
        <p class="text-muted-foreground">It becomes your active formation.</p>
      {/if}
    </div>
  {/if}
  <ul class="xi-lines" aria-label="What placing the eleven will do">
    {#each xi.lines as line (line)}
      <li>{line}</li>
    {/each}
  </ul>
  {#if unplaced !== null}
    <p class="text-muted-foreground">{unplaced}</p>
  {/if}
{/if}

<style>
  .xi-lines {
    display: grid;
    gap: 2px;
    margin: 0;
    padding-left: 1.2em;
  }
</style>
