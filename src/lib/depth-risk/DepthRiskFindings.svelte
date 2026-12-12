<!-- The depth risk of the formation tab that is open (ADR 0012 §8, ADR 0029
     §4), so a manager can ask "what if I switched?": a Card with one Finding
     row per finding, its description counting findings. Clicking a row hands
     its position to the screen, which selects it. The page derives the
     findings, not `activeSave`, which analyses the active formation for
     summaries elsewhere. Past `SHOWN` findings the card shows the worst
     few, in their own order, until "Show all" opens the rest, so the pitch
     stays in view. An empty squad has nothing to analyse, so it gets one
     plain Alert instead: an empty new save isn't a problem. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { Finding } from '@thoross/fm-squad-planner-design-system'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import type { Finding as DepthFinding } from './depth-risk.ts'
  import { findingText } from './words.ts'

  let {
    save,
    findings,
    emptySquad = false,
    onselect,
  }: {
    save: SaveBundle
    /** The open tab's findings, in ADR 0012 §7's order. */
    findings: readonly DepthFinding[]
    /** The club has no players, so every position is empty. */
    emptySquad?: boolean
    onselect: (positionId: string) => void
  } = $props()

  const codes = $derived(new Map(save.formation_positions.map((p) => [p.id, p.slot_code])))
  const names = $derived(new Map(save.players.map((p) => [p.id, p.name])))
  const name = (id: string) => names.get(id)!

  const SHOWN = 3
  const RANK = { critical: 0, warning: 1, note: 2 } as const
  let all = $state(false)
  const worst = $derived(
    new Set(
      [...findings]
        .sort((a, b) => RANK[a.severity] - RANK[b.severity])
        .slice(0, SHOWN)
        .map((f) => f.key),
    ),
  )
  const shown = $derived(all ? findings : findings.filter((f) => worst.has(f.key)))
</script>

{#if emptySquad}
  <Alert.Root>
    <Alert.Title>Nobody is in the squad yet</Alert.Title>
    <Alert.Description>Every position is empty, so there is no depth to judge.</Alert.Description>
  </Alert.Root>
{:else}
  <Card.Root role="region" aria-labelledby="depth-risk-heading">
    <Card.Header>
      <Card.Title id="depth-risk-heading"><h2>Depth risk</h2></Card.Title>
      <Card.Description>
        {findings.length === 0
          ? 'No depth risks in this formation.'
          : findings.length === 1
            ? '1 finding'
            : `${findings.length} findings`}
      </Card.Description>
    </Card.Header>
    {#if findings.length > 0}
      <Card.Content>
        <ul class="grid gap-1.5">
          {#each shown as finding (finding.key)}
            <li>
              <Finding
                severity={finding.severity}
                position={codes.get(finding.formation_position_id)!}
                text={findingText(finding, name)}
                onclick={() => onselect(finding.formation_position_id)}
              />
            </li>
          {/each}
        </ul>
        {#if findings.length > SHOWN}
          <Button variant="link" size="sm" class="mt-1 px-0" onclick={() => (all = !all)}>
            {all ? 'Show the worst 3' : `Show all ${findings.length}`}
          </Button>
        {/if}
      </Card.Content>
    {/if}
  </Card.Root>
{/if}
