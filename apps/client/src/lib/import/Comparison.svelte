<!-- The one comparison every exception is resolved in (ADR 0016 §2; Figma
     43-2, 131-4): the file row and the squad players it could be, values that
     match in bold, and the answers. It holds no state; an answer is handed
     back as decisions. -->
<script lang="ts">
  import * as Table from '@thoross/fm-squad-planner-design-system/ui/table'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { COLUMNS, type Answer, type Comparison } from './comparison.ts'
  import RatingText from './RatingText.svelte'

  let {
    comparison,
    onanswer,
  }: {
    comparison: Comparison
    onanswer: (answer: Answer) => void
  } = $props()
</script>

{#snippet answers(list: readonly Answer[], variant: 'secondary' | 'outline')}
  {#each list as a (a.label)}
    <Button size="sm" {variant} onclick={() => onanswer(a)}>{a.label}</Button>
  {/each}
{/snippet}

<div class="grid gap-2">
  {#if comparison.lines.length > 0}
    <div class="card">
      <Table.Root>
        <caption class="caption">{comparison.caption}</caption>
        <Table.Header>
          <Table.Row class="hover:bg-transparent">
            <td></td>
            {#each COLUMNS as column (column)}
              <Table.Head scope="col">{column}</Table.Head>
            {/each}
            <td></td>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#each comparison.lines as line, i (i)}
            <Table.Row
              class={line.struck ? 'struck' : undefined}
              data-state={i === 0 ? 'selected' : undefined}
            >
              <Table.Head scope="row" class="label">{line.label}</Table.Head>
              {#each line.cells as cell, c (c)}
                <Table.Cell class={cell.same ? 'font-bold' : undefined}>
                  {#if cell.rating === undefined}
                    {cell.text}
                  {:else}
                    <RatingText rating={cell.rating} />
                  {/if}
                </Table.Cell>
              {/each}
              <Table.Cell class="text-right">
                <span class="inline-flex gap-1">{@render answers(line.answers, 'secondary')}</span>
              </Table.Cell>
            </Table.Row>
          {/each}
        </Table.Body>
      </Table.Root>
    </div>
    <p class="text-xs text-muted-foreground">Bold values match the row from the file.</p>
  {:else}
    <p class="font-semibold">{comparison.caption}</p>
  {/if}
  {#if comparison.answers.length > 0}
    <div class="flex flex-wrap gap-1">{@render answers(comparison.answers, 'outline')}</div>
  {/if}
</div>

<style>
  .card {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    overflow: hidden;
  }
  .caption {
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--border);
    font-weight: 600;
    text-align: left;
  }
  .card :global(.label) {
    color: var(--text-muted);
    font-weight: 400;
  }
  .card :global(tbody tr:last-child) {
    border-bottom: 0;
  }
  .card :global(.struck) {
    text-decoration: line-through;
    opacity: 0.6;
  }
</style>
