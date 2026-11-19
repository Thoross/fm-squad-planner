<!-- Squad statistics (ADR 0018): the active club's current squad, as
     `activeSave.squadStats` describes it. The page only lays the value out:
     averages draw through the ratings module, nations through `Nation`, and
     playing-time labels come from the catalogue. Loaned-out players are a
     count and nothing more. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import { playingTimeLabelOf } from '@thoross/fm-squad-planner-shared/catalogue'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { Button } from '#lib/components/ui/button/index.ts'
  import * as Empty from '#lib/components/ui/empty/index.ts'
  import Nation from '#lib/design-system/Nation.svelte'
  import Stars from '#lib/design-system/Stars.svelte'
  import { notAveragedText, oneDecimal } from '#lib/ratings/display.ts'

  const stats = $derived(activeSave.squadStats)
</script>

{#snippet average(label: string, value: number, count: number)}
  <dt>{label}</dt>
  <dd><Stars rating={{ kind: 'average', value, count }} size="lg" /></dd>
{/snippet}

{#snippet bar(count: number, tone: 'gold' | 'grey')}
  <span class="bar" data-tone={tone} style:width={`${count * 0.75}rem`} aria-hidden="true"></span>
{/snippet}

<h1 class="mb-4 text-2xl font-bold">Squad statistics</h1>

{#if stats}
  {#if stats.headcount.total + stats.headcount.loaned_out === 0}
    <Empty.Root class="border border-dashed">
      <Empty.Header>
        <Empty.Title>No players to describe yet.</Empty.Title>
        <Empty.Description
          >Bring your squad in from Football Manager to see its statistics.</Empty.Description
        >
      </Empty.Header>
      <Empty.Content>
        <Button href={resolve('/(app)/import')}>Import a squad from FM</Button>
      </Empty.Content>
    </Empty.Root>
  {:else}
    <div class="grid gap-8 md:grid-cols-2">
      <section aria-labelledby="headcount">
        <h2 id="headcount">Headcount</h2>
        <dl>
          <dt>Players</dt>
          <dd>{stats.headcount.total}</dd>
          <dt>First team</dt>
          <dd>{stats.headcount.first_team}</dd>
          <dt>Youth</dt>
          <dd>{stats.headcount.youth}</dd>
          <dt>On loan</dt>
          <dd>{stats.headcount.on_loan}</dd>
          <dt>Loaned out</dt>
          <dd>{stats.headcount.loaned_out}</dd>
        </dl>
        <p class="note">On-loan players are counted. Loaned-out players are not.</p>
      </section>

      <section aria-labelledby="ability">
        <h2 id="ability">Ability</h2>
        {#if stats.ability.count === 0}
          <p>No first-team players to average.</p>
        {:else}
          <!-- With first-team players to average, every figure is a number. -->
          <dl>
            {@render average('Current ability', stats.ability.current!, stats.ability.count)}
            {@render average('Potential floor', stats.ability.floor!, stats.ability.count)}
            {@render average('Potential ceiling', stats.ability.ceiling!, stats.ability.count)}
          </dl>
        {/if}
        <p class="note">{notAveragedText(stats.ability.youth_count)}</p>
      </section>

      <section aria-labelledby="age">
        <h2 id="age">Age</h2>
        <dl>
          <dt>Average age</dt>
          <dd>{stats.age.average === null ? 'Unknown' : oneDecimal(stats.age.average)}</dd>
          {#if stats.age.unknown_age > 0}
            <dt>Age unknown</dt>
            <dd>{stats.age.unknown_age}</dd>
          {/if}
        </dl>
        <table>
          <thead>
            <tr>
              <th scope="col">Age</th>
              <th scope="col">First team</th>
              <th scope="col">Youth</th>
            </tr>
          </thead>
          <tbody>
            {#each stats.age.profile as { age, first_team, youth } (age)}
              <tr>
                <th scope="row">{age}</th>
                <td>{first_team}{@render bar(first_team, 'gold')}</td>
                <td>{youth}{@render bar(youth, 'grey')}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="nationalities">
        <h2 id="nationalities">Nationalities</h2>
        <ul>
          {#each stats.nationalities.entries as { code, count } (code)}
            <li><Nation {code} /> <span class="count">{count}</span></li>
          {/each}
        </ul>
        {#if stats.nationalities.unknown_nationality > 0}
          <dl>
            <dt>Nationality unknown</dt>
            <dd>{stats.nationalities.unknown_nationality}</dd>
          </dl>
        {/if}
      </section>

      <section aria-labelledby="playing-time">
        <h2 id="playing-time">Playing time</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Category</th>
              <th scope="col">Players</th>
            </tr>
          </thead>
          <tbody>
            {#each stats.playing_time.entries as { category, count } (category)}
              <tr>
                <th scope="row">{playingTimeLabelOf(category)}</th>
                <td>{count}</td>
              </tr>
            {/each}
            <tr>
              <th scope="row">Unset</th>
              <td>{stats.playing_time.unset}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section aria-labelledby="coverage">
        <h2 id="coverage">Position coverage</h2>
        <table>
          <thead>
            <tr>
              <th scope="col" rowspan="2">Group</th>
              <th scope="colgroup" colspan="2">Covering</th>
              <th scope="colgroup" colspan="2">Natural</th>
              <th scope="col" rowspan="2"><span class="sr-only">Active formation</span></th>
            </tr>
            <tr>
              <th scope="col">First team</th>
              <th scope="col">Youth</th>
              <th scope="col">First team</th>
              <th scope="col">Youth</th>
            </tr>
          </thead>
          <tbody>
            {#each stats.coverage as { group, covering, natural, in_active_formation } (group)}
              <tr class:unused={!in_active_formation}>
                <th scope="row">{group}</th>
                <td>{covering.first_team}</td>
                <td>{covering.youth}</td>
                <td>{natural.first_team}</td>
                <td>{natural.youth}</td>
                <td>{in_active_formation ? 'In formation' : ''}</td>
              </tr>
            {/each}
          </tbody>
        </table>
        <p class="note">
          A player counts in every group they cover. Natural is the group of their best position.
        </p>
      </section>
    </div>
  {/if}
{/if}

<style>
  h2 {
    margin-bottom: var(--space-2);
    font-size: var(--text-lg);
    font-weight: 600;
  }
  dl {
    display: grid;
    grid-template-columns: max-content auto;
    gap: var(--space-1) var(--space-4);
    align-items: center;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    font-variant-numeric: tabular-nums;
  }
  table {
    margin-top: var(--space-2);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  th,
  td {
    padding: var(--space-0) var(--space-2);
    text-align: left;
  }
  thead th {
    color: var(--text-muted);
    font-weight: 500;
  }
  tr.unused {
    color: var(--text-muted);
  }
  ul {
    display: grid;
    gap: var(--space-1);
  }
  .count,
  .note {
    color: var(--text-muted);
  }
  .note {
    margin-top: var(--space-2);
    font-size: var(--text-sm);
  }
  .bar {
    display: inline-block;
    height: 0.6em;
    margin-left: var(--space-1);
    border-radius: 1px;
    vertical-align: middle;
    &[data-tone='gold'] {
      background: var(--star-gold);
    }
    &[data-tone='grey'] {
      background: var(--star-grey);
    }
  }
</style>
