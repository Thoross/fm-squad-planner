<!-- An update's changes (Figma 93-2, Change Row): each field as the squad has
     it and as the file would leave it, with Keep to hold the squad's value.
     A kept field leaves the diff but keeps its row, as *Keeping … · Undo*,
     until it is undone or corrected to something else. -->
<script lang="ts">
  import * as Table from '@thoross/fm-squad-planner-design-system/ui/table'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Icon } from '@thoross/fm-squad-planner-design-system'
  import { FIELD_LABELS, abilityRating, valueText, type FieldChange } from './propose.ts'
  import RatingText from './RatingText.svelte'

  let {
    diff,
    kept,
    currency,
    onkeep,
    onundo,
  }: {
    diff: readonly FieldChange[]
    kept: readonly FieldChange[]
    currency: string
    onkeep: (change: FieldChange) => void
    onundo: (change: FieldChange) => void
  } = $props()

  /** Every change in the diff's field order, a kept one in the row it had. */
  const FIELD_ORDER = Object.keys(FIELD_LABELS)
  const rows = $derived(
    [
      ...diff.map((change) => ({ change, kept: false })),
      ...kept.map((change) => ({ change, kept: true })),
    ].sort((a, b) => FIELD_ORDER.indexOf(a.change.field) - FIELD_ORDER.indexOf(b.change.field)),
  )
</script>

{#snippet value(change: FieldChange, value: unknown)}
  {@const rating = abilityRating(change.field, value)}
  {#if rating === null}
    {valueText(change.field, value, currency)}
  {:else}
    <RatingText {rating} />
  {/if}
{/snippet}

<div class="changes">
  <p class="title">{`${rows.length} ${rows.length === 1 ? 'change' : 'changes'}`}</p>
  <Table.Root>
    <Table.Header>
      <Table.Row class="hover:bg-transparent">
        <Table.Head>Player field</Table.Head>
        <Table.Head>Current squad</Table.Head>
        <Table.Head><span class="sr-only">to</span></Table.Head>
        <Table.Head>Import file</Table.Head>
        <Table.Head><span class="sr-only">Keep</span></Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each rows as { change, kept } (change.field)}
        <Table.Row>
          <Table.Cell class="label">{FIELD_LABELS[change.field]}</Table.Cell>
          {#if kept}
            <Table.Cell colspan={4}>
              <span class="inline-flex items-center gap-1">
                {`Keeping ${valueText(change.field, change.from, currency)} ·`}
                <Button
                  size="xs"
                  variant="link"
                  class="h-auto px-0"
                  aria-label={`Undo keeping ${FIELD_LABELS[change.field]}`}
                  onclick={() => onundo(change)}
                >
                  Undo
                </Button>
              </span>
            </Table.Cell>
          {:else}
            <Table.Cell>{@render value(change, change.from)}</Table.Cell>
            <Table.Cell class="w-0 px-0"><Icon name="arrow-right" size="sm" /></Table.Cell>
            <Table.Cell>
              <span class="inline-flex flex-wrap items-center gap-x-2">
                {@render value(change, change.to)}
                {#if !change.comparable}
                  <span class="warn">different scale — not comparable</span>
                {:else if change.lower}
                  <span class="warn">↓ lower than now</span>
                {/if}
              </span>
            </Table.Cell>
            <Table.Cell class="text-right">
              <Button size="xs" variant="secondary" onclick={() => onkeep(change)}>
                {`Keep ${valueText(change.field, change.from, currency)}`}
              </Button>
            </Table.Cell>
          {/if}
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>
</div>

<style>
  .changes {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .title {
    margin: 0;
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border);
    font-weight: 600;
  }
  .changes :global(thead) {
    background: var(--surface);
  }
  .changes :global(tbody tr:last-child) {
    border-bottom: 0;
  }
  .changes :global(.label) {
    color: var(--text-muted);
  }
  .warn {
    color: var(--error);
  }
</style>
