<!-- The depth risk of the formation tab that is open (ADR 0012 §8, ADR 0029
     §4), so a manager can ask "what if I switched?": a Card with one Finding
     row per finding, its description counting findings. Clicking a row hands
     its position to the screen, which selects it. The page derives the
     findings, not `activeSave`, which analyses the active formation for
     summaries elsewhere. An empty squad has nothing to analyse, so it gets
     one Alert instead. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { Finding } from '@thoross/fm-squad-planner-design-system'
  import * as Alert from '@thoross/fm-squad-planner-design-system/ui/alert'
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
</script>

{#if emptySquad}
  <Alert.Root variant="destructive">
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
          {#each findings as finding (finding.key)}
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
      </Card.Content>
    {/if}
  </Card.Root>
{/if}
