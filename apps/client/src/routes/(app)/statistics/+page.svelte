<!-- Squad statistics (ADR 0018): the active club's current squad, as
     `activeSave.squadStats` describes it. The page only lays the value out:
     averages draw through the ratings module, nations through `Nation`, and
     playing-time labels come from the catalogue. Loaned-out players are a
     count and nothing more.

     Layout: a summary band answers "how big, how old, how good"; position
     coverage, the part a manager acts on, leads the body; age and playing
     time sit beside it; nationalities close the page. -->
<script lang="ts">
  import { resolve } from '$app/paths'
  import {
    playingTimeFitOf,
    playingTimeLabelOf,
    type PlayingTimeFit,
  } from '@thoross/fm-squad-planner-shared/catalogue'
  import { activeSave } from '#lib/save/active-save.svelte.ts'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import * as Empty from '@thoross/fm-squad-planner-design-system/ui/empty'
  import { Nation, oneDecimal, Stars } from '@thoross/fm-squad-planner-design-system'

  const stats = $derived(activeSave.squadStats)
  // Null with no active season: no limit to count toward.
  const registered = $derived(activeSave.registration?.squad.count ?? null)

  type Stats = NonNullable<typeof stats>
  type Coverage = Stats['coverage'][number]
  type Split = Coverage['covering']

  /** A used group with no cover is a hole; with youth cover only, a maybe. */
  function coverageStatus({ covering, in_active_formation }: Coverage): string {
    if (!in_active_formation) {
      return ''
    }
    if (covering.first_team + covering.youth === 0) {
      return '✕ No cover'
    }
    return covering.first_team === 0 ? '? Youth only' : 'In formation'
  }

  type Pip = { tone: 'gold' | 'grey'; natural: boolean }

  /**
   * One pip per player in the group: natural players filled, players who
   * only cover it as rings; first team gold, then youth grey.
   */
  function pips({ covering, natural }: Coverage): Pip[] {
    const scale = (tone: Pip['tone'], cover: number, nat: number): Pip[] => [
      ...Array.from({ length: nat }, () => ({ tone, natural: true })),
      ...Array.from({ length: Math.max(0, cover - nat) }, () => ({ tone, natural: false })),
    ]
    return [
      ...scale('gold', covering.first_team, natural.first_team),
      ...scale('grey', covering.youth, natural.youth),
    ]
  }

  const players = (n: number, kind = ''): string => `${n} ${kind}${n === 1 ? 'player' : 'players'}`

  /** `3`, or `3 (1 Y)` when some of them are youth. */
  const count = ({ first_team, youth }: Split): string =>
    youth > 0 ? `${first_team + youth} (${youth} Y)` : `${first_team}`

  /** The players who cover a group without it being their natural one. */
  const coverOnly = ({ covering, natural }: Coverage): Split => ({
    first_team: Math.max(0, covering.first_team - natural.first_team),
    youth: Math.max(0, covering.youth - natural.youth),
  })

  /** The pips in words, for screen readers and the hover title. */
  function coverText(covering: Split, natural: Split): string {
    if (covering.first_team + covering.youth === 0) {
      return 'No players'
    }
    return [
      `${covering.first_team} first team (${natural.first_team} natural)`,
      `${covering.youth} youth (${natural.youth} natural)`,
    ].join(', ')
  }

  /** Playing time by the players a category fits: any player on the left, the rest beside it. */
  const FITS: [PlayingTimeFit, string][] = [
    ['any', 'Any player'],
    ['goalkeeper', 'Goalkeepers only'],
    ['outfield', 'Outfield only'],
  ]

  /** A segment's height against the tallest column; each gives up 1px to the 2px gap. */
  const share = (n: number, peak: number): string => `calc(${(n / peak) * 100}% - 1px)`
</script>

<svelte:head>
  <title>Squad statistics · FM Squad Planner</title>
</svelte:head>

<h1 class="text-xl font-semibold">Squad statistics</h1>

{#if stats}
  {#if stats.headcount.total + stats.headcount.loaned_out === 0}
    <Empty.Root class="border">
      <Empty.Header>
        <Empty.Title>No players to describe yet.</Empty.Title>
        <Empty.Description>
          Bring your squad in from Football Manager to see its statistics.
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button href={resolve('/(app)/import')}>Import a squad from FM</Button>
      </Empty.Content>
    </Empty.Root>
  {:else}
    <!-- Without an active formation no group is in use, so none is muted or judged. -->
    {@const formationActive = stats.coverage.some((c) => c.in_active_formation)}
    <!-- The tallest age column, which fills the histogram's height. -->
    {@const agePeak = Math.max(1, ...stats.age.profile.map((p) => p.first_team + p.youth))}
    <!-- Every age is labelled while they fit; past 20 columns, the even ones. -->
    {@const labelEveryAge = stats.age.profile.length <= 20}
    <div class="page">
      <section aria-labelledby="summary">
        <h2 id="summary" class="sr-only">Summary</h2>
        <Card.Root size="sm" class="px-0">
          <dl class="summary">
            <div class="tile">
              <dt>At the club</dt>
              <dd class="figure">{stats.headcount.total}</dd>
              <dd class="sub">
                {`${stats.headcount.first_team} first team · ${stats.headcount.youth} youth`}
              </dd>
              <dd class="sub">
                {`On loan ${stats.headcount.on_loan}, counted · Loaned out ${stats.headcount.loaned_out}, not counted`}
              </dd>
              {#if registered !== null}
                <dd class="sub">{`${registered} count toward the squad limit`}</dd>
              {/if}
              {#if stats.headcount.loaned_out > 0}
                <dd class="sub">The Squad box above can count loaned-out players.</dd>
              {/if}
            </div>

            <div class="tile">
              <dt>Average age</dt>
              <dd class="figure">
                {stats.age.average === null ? 'Unknown' : oneDecimal(stats.age.average)}
              </dd>
              <dd class="sub">
                {stats.age.unknown_age > 0
                  ? `Age unknown for ${players(stats.age.unknown_age)}`
                  : 'Every age known'}
              </dd>
            </div>

            <div class="tile">
              <dt>Current ability</dt>
              {#if stats.ability.count === 0}
                <dd class="none">No first-team players to average.</dd>
              {:else}
                <!-- With first-team players to average, every figure is a number. -->
                {@const { current, floor, ceiling, count: averaged } = stats.ability}
                <!-- The exact figures at a glance; the stars' own names already read them out. -->
                <dd class="figure rating">
                  <span aria-hidden="true">{oneDecimal(current!)}</span>
                  <Stars rating={{ kind: 'average', value: current!, count: averaged }} size="md" />
                </dd>
                <dd class="rating">
                  <span>Potential</span>
                  <Stars
                    rating={{
                      kind: 'average_potential',
                      floor: floor!,
                      ceiling: ceiling!,
                      count: averaged,
                    }}
                    size="md"
                  />
                  <span class="rating-figure" aria-hidden="true">
                    {`${oneDecimal(floor!)}–${oneDecimal(ceiling!)}`}
                  </span>
                </dd>
              {/if}
              <dd class="sub">
                {#if stats.ability.count > 0}
                  {`Averaged across ${players(stats.ability.count, 'first-team ')}.`}
                {/if}
                {#if stats.ability.youth_count > 0}
                  {`${players(stats.ability.youth_count, 'youth ')} not included.`}
                {/if}
              </dd>
            </div>
          </dl>
        </Card.Root>
      </section>

      <div class="body">
        <section aria-labelledby="coverage" class="coverage">
          <h2 id="coverage">Position coverage</h2>
          <p class="note">
            {#if formationActive}
              Groups your active formation uses are marked.
            {:else}
              No active formation, so no group is marked as in use.
            {/if}
          </p>
          <div class="legend" aria-hidden="true">
            <span><span class="pip" data-tone="gold" data-natural></span>Natural</span>
            <span><span class="pip" data-tone="gold"></span>Can cover</span>
            <span><span class="swatch" data-tone="gold"></span>First team</span>
            <span><span class="swatch" data-tone="grey"></span>Youth</span>
          </div>
          <table>
            <thead>
              <tr>
                <th scope="col">Group</th>
                <th scope="col">Players</th>
                <th scope="col">Formation</th>
                <th scope="col">Natural</th>
                <th scope="col">Can cover</th>
              </tr>
            </thead>
            <tbody>
              {#each stats.coverage as entry (entry.group)}
                {@const status = coverageStatus(entry)}
                {@const text = coverText(entry.covering, entry.natural)}
                <tr class:unused={formationActive && !entry.in_active_formation}>
                  <th scope="row">{entry.group}</th>
                  <td title={text}>
                    <span class="pips" aria-hidden="true">
                      {#each pips(entry) as pip, index (index)}
                        <span class="pip" data-tone={pip.tone} data-natural={pip.natural || null}
                        ></span>
                      {:else}
                        <span class="zero">0</span>
                      {/each}
                    </span>
                    <span class="sr-only">{text}</span>
                  </td>
                  <td class:problem={status.startsWith('✕')}>{status}</td>
                  <td>{count(entry.natural)}</td>
                  <td>{count(coverOnly(entry))}</td>
                </tr>
              {/each}
            </tbody>
          </table>
          <p class="note">
            A player shows in every group they can cover. Natural is the group of their best
            position.
          </p>
        </section>

        <div class="side">
          <section aria-labelledby="age">
            <h2 id="age">Age profile</h2>
            <div class="legend" aria-hidden="true">
              <span><span class="swatch" data-tone="gold"></span>First team</span>
              <span><span class="swatch" data-tone="grey"></span>Youth</span>
            </div>
            <!-- The histogram is for the eye; the table below carries the same counts
                 for screen readers. Hover a column for its figures. -->
            <div class="histogram" aria-hidden="true">
              {#each stats.age.profile as { age, first_team, youth } (age)}
                <div class="column" title={`Age ${age}: ${first_team} first team, ${youth} youth`}>
                  <div class="stack">
                    {#if first_team + youth > 0}
                      <small class="total">{first_team + youth}</small>
                    {/if}
                    {#if youth > 0}
                      <span class="segment" data-tone="grey" style:height={share(youth, agePeak)}
                      ></span>
                    {/if}
                    {#if first_team > 0}
                      <span
                        class="segment"
                        data-tone="gold"
                        style:height={share(first_team, agePeak)}
                      ></span>
                    {/if}
                  </div>
                  <span class="age">{labelEveryAge || age % 2 === 0 ? age : ''}</span>
                </div>
              {/each}
            </div>
            <table class="sr-only">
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
                    <td>{first_team}</td>
                    <td>{youth}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </section>

          <section aria-labelledby="playing-time">
            <h2 id="playing-time">Playing time</h2>
            {#if stats.playing_time.entries.every((e) => e.count === 0)}
              <!-- Nothing recorded: a column of zeros would say nothing. -->
              <p class="text-sm text-muted-foreground">
                {`No playing time is set for ${stats.playing_time.unset === 1 ? 'the 1 player' : `any of the ${stats.playing_time.unset} players`}. Set it in a player’s editor, or import it from FM.`}
              </p>
            {:else}
              <div class="playing-time">
                {#each FITS as [fit, name] (fit)}
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">{name}</th>
                        <th scope="col"><span class="sr-only">Players</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {#each stats.playing_time.entries.filter((e) => playingTimeFitOf(e.category) === fit) as { category, count } (category)}
                        <tr>
                          <th scope="row">{playingTimeLabelOf(category)}</th>
                          <td>{count}</td>
                        </tr>
                      {/each}
                      {#if fit === 'any'}
                        <tr>
                          <th scope="row">Unset</th>
                          <td>{stats.playing_time.unset}</td>
                        </tr>
                      {/if}
                    </tbody>
                  </table>
                {/each}
              </div>
            {/if}
          </section>
        </div>
      </div>

      <section aria-labelledby="nationalities">
        <h2 id="nationalities">Nationalities</h2>
        <ul class="nations">
          {#each stats.nationalities.entries as { code, count } (code)}
            <li><Nation {code} /> <span class="count">{count}</span></li>
          {/each}
        </ul>
        {#if stats.nationalities.unknown_nationality > 0}
          <p class="note">
            Nationality unknown for {players(stats.nationalities.unknown_nationality)}.
          </p>
        {/if}
      </section>
    </div>
  {/if}
{/if}

<style>
  .page {
    display: grid;
    gap: var(--space-6);
  }
  /* A grid item may shrink below its content, so nothing pushes past the gutter. */
  .page > *,
  .body > *,
  .side > * {
    min-width: 0;
  }
  h2 {
    margin-bottom: var(--space-2);
    font-size: var(--text-lg);
    font-weight: 600;
    text-wrap: balance;
  }
  .note {
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-wrap: pretty;
  }
  table {
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    border-collapse: collapse;
  }
  th,
  td {
    padding: var(--space-1) var(--space-2);
    text-align: left;
  }
  thead th {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: 500;
  }
  tbody th {
    font-weight: 500;
  }

  /* Summary band: three tiles split by hairlines. */
  .summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }
  .tile {
    display: grid;
    align-content: start;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-4);
  }
  /* Phone: the two counts share a row, ability spans the next. */
  .tile:nth-child(2) {
    border-left: 1px solid var(--border);
  }
  .tile:nth-child(3) {
    grid-column: 1 / -1;
    border-top: 1px solid var(--border);
  }
  .tile dt {
    color: var(--text-muted);
    font-size: var(--text-xs);
  }
  .figure {
    font-size: var(--text-xl);
    font-variant-numeric: tabular-nums;
    line-height: 1.2;
  }
  .sub,
  .none {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .none {
    font-size: var(--text-sm);
  }
  .rating {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-sm);
  }
  .figure.rating {
    font-size: var(--text-xl);
  }
  .rating-figure {
    color: var(--text-muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  @media (min-width: 48rem) {
    .summary {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2fr);
    }
    .tile:nth-child(3) {
      grid-column: auto;
      border-top: 0;
      border-left: 1px solid var(--border);
    }
  }

  /* Body: coverage leads; age and playing time beside it on a wide screen. */
  .body {
    display: grid;
    gap: var(--space-6);
  }
  .side {
    display: grid;
    align-content: start;
    gap: var(--space-6);
  }
  @media (min-width: 64rem) {
    .body {
      grid-template-columns: minmax(0, 7fr) minmax(0, 5fr);
      gap: var(--space-7);
    }
  }

  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-4);
    margin-top: var(--space-2);
    color: var(--text-muted);
    font-size: var(--text-xs);
  }
  .legend > span {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .swatch {
    width: 10px;
    height: 10px;
    border-radius: var(--radius-sm);
  }

  /* Coverage */
  /* Hugs its content, so a group's status stays near its name on a wide screen. */
  .coverage table {
    min-width: min(100%, 28rem);
    margin-block: var(--space-2);
  }
  .coverage tbody tr {
    border-top: 1px solid var(--border);
  }
  .coverage tbody th,
  .coverage td:not(:first-of-type) {
    white-space: nowrap;
  }
  .pips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px;
    min-height: 1.25rem;
  }
  .pip {
    width: 10px;
    height: 10px;
    border: 2px solid var(--pip);
    border-radius: 50%;
    &[data-tone='gold'] {
      --pip: var(--star-gold);
    }
    &[data-tone='grey'] {
      --pip: var(--star-grey);
    }
    &[data-natural] {
      background: var(--pip);
    }
  }
  .zero {
    color: var(--text-muted);
  }
  tr.unused {
    color: var(--text-muted);
    & .pips {
      opacity: 0.55;
    }
  }
  td.problem {
    color: var(--error);
    font-weight: 600;
  }

  /* Age profile */
  .histogram {
    display: flex;
    gap: 2px;
    margin-top: var(--space-2);
  }
  .column {
    display: grid;
    flex: 1 1 0;
    min-width: 0;
    max-width: 2rem;
    gap: var(--space-1);
  }
  .stack {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 2px;
    height: 8.25rem;
    padding-top: 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  /* Sits on its column and takes no height, so the tallest one's count fills the top padding. */
  .total {
    flex: none;
    height: 0.75rem;
    margin-block: -0.75rem -2px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 0.75rem;
    text-align: center;
  }
  .stack > .segment:first-of-type {
    border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  }
  .age {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .segment[data-tone='gold'],
  .swatch[data-tone='gold'] {
    background: var(--star-gold);
  }
  .segment[data-tone='grey'],
  .swatch[data-tone='grey'] {
    background: var(--star-grey);
  }

  /* Playing time: FM's order within each group, zeros kept so the shape is stable.
     Any player on the left; goalkeepers and outfield stacked beside it. */
  .playing-time {
    display: grid;
    align-items: start;
    gap: 0 var(--space-4);
  }
  @media (min-width: 40rem) {
    .playing-time {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      grid-template-rows: auto 1fr;
      & > :first-child {
        grid-row: span 2;
      }
    }
  }
  .playing-time table {
    width: 100%;
  }
  .playing-time tr {
    border-bottom: 1px solid var(--border);
  }
  .playing-time thead th {
    color: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
  }
  .playing-time td {
    width: 1%;
    text-align: right;
  }

  /* Nationalities */
  .nations {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(10rem, 1fr));
    gap: var(--space-1) var(--space-4);
  }
  .count {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }
</style>
