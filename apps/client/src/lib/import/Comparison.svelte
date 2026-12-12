<!-- The one comparison every exception is resolved in (ADR 0016 §2): the file
     row and the squad players it could be, values that match in bold, and the
     answers. It holds no state; an answer is handed back as decisions. -->
<script lang="ts">
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { COLUMNS, type Answer, type Comparison } from './comparison.ts'

  let {
    comparison,
    onanswer,
  }: {
    comparison: Comparison
    onanswer: (answer: Answer) => void
  } = $props()
</script>

{#snippet answers(list: readonly Answer[])}
  {#each list as a (a.label)}
    <Button size="sm" variant="outline" onclick={() => onanswer(a)}>{a.label}</Button>
  {/each}
{/snippet}

<div class="comparison">
  {#if comparison.lines.length > 0}
    <div class="scroll">
      <table>
        <caption>{comparison.caption}</caption>
        <thead>
          <tr>
            <td></td>
            {#each COLUMNS as column (column)}
              <th scope="col">{column}</th>
            {/each}
            <td></td>
          </tr>
        </thead>
        <tbody>
          {#each comparison.lines as line, i (i)}
            <tr class:struck={line.struck} class:first={i === 0}>
              <th scope="row">{line.label}</th>
              {#each line.cells as cell, c (c)}
                <td class:same={cell.same}>{cell.text}</td>
              {/each}
              <td class="answers">{@render answers(line.answers)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p class="caption">{comparison.caption}</p>
  {/if}
  {#if comparison.answers.length > 0}
    <div class="answers">{@render answers(comparison.answers)}</div>
  {/if}
</div>

<style>
  .comparison {
    display: grid;
    gap: var(--space-2);
  }
  .scroll {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  caption,
  .caption {
    margin: 0;
    padding-bottom: var(--space-1);
    font-weight: 600;
    text-align: left;
  }
  th,
  td {
    padding: 3px 8px;
    border-bottom: 1px solid var(--surface-2);
    text-align: left;
    white-space: nowrap;
  }
  thead th {
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--muted-foreground);
  }
  tbody th {
    font-weight: 400;
    color: var(--muted-foreground);
  }
  tr.first {
    background: var(--surface);
  }
  td.same {
    font-weight: 700;
  }
  tr.struck td,
  tr.struck th {
    text-decoration: line-through;
    opacity: 0.6;
  }
  .answers {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
  }
</style>
