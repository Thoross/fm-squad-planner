<!-- The depth risk of the formation tab that is open (ADR 0012 §8, ADR 0029
     §4), so a manager can ask "what if I switched?": a Card with one Finding
     row per finding, its description counting findings. Clicking a row hands
     its position to the screen, which selects it. The page derives the
     findings, not `activeSave`, which analyses the active formation for
     summaries elsewhere. Past `SHOWN` findings the card shows the worst
     few, in their own order, until "Show all" opens the rest, so the pitch
     stays in view. An empty squad has nothing to analyse, so the card only
     says so: an empty new save isn't a problem. It sits below the pitch, as
     in Figma (FA 19). -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import { Finding } from '@thoross/fm-squad-planner-design-system'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import * as Card from '@thoross/fm-squad-planner-design-system/ui/card'
  import type { Finding as DepthFinding } from './depth-risk.ts'
  import { findingText } from './words.ts'

  let {
    save,
    findings,
    positions,
    emptySquad = false,
    onselect,
  }: {
    save: SaveBundle
    /** The open tab's findings, in ADR 0012 §7's order. */
    findings: readonly DepthFinding[]
    /** How many positions the open tab's formation has. */
    positions: number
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

  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  // `1 critical · 3 warnings · 1 note. 5 positions have no risk.`, as Figma words it.
  const description = $derived.by(() => {
    if (emptySquad) {
      return 'No players yet, so every position is empty. Findings appear here once the squad is in.'
    }
    if (findings.length === 0) {
      return 'No depth risks in this formation.'
    }
    const of = (severity: DepthFinding['severity']) =>
      findings.filter((f) => f.severity === severity).length
    const tally = [
      [of('critical'), 'critical', 'critical'],
      [of('warning'), 'warning', 'warnings'],
      [of('note'), 'note', 'notes'],
    ] as const
    const safe = positions - new Set(findings.map((f) => f.formation_position_id)).size
    return [
      `${tally
        .filter(([n]) => n > 0)
        .map(([n, one, many]) => count(n, one, many))
        .join(' · ')}.`,
      safe > 0 && `${count(safe, 'position has', 'positions have')} no risk.`,
      'Select a finding to open its position.',
    ]
      .filter(Boolean)
      .join(' ')
  })
</script>

<Card.Root role="region" aria-labelledby="depth-risk-heading">
  <Card.Header>
    <Card.Title id="depth-risk-heading"><h2>Depth risk</h2></Card.Title>
    <Card.Description>{description}</Card.Description>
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
