<!-- The depth risk of the formation tab that is open (ADR 0012 §8), so a
     manager can ask "what if I switched?". The findings are derived here,
     not on `activeSave`, which analyses the active formation for summaries
     elsewhere. The module gives ids; this component owns the words, and looks
     the names up in the save. -->
<script lang="ts">
  import type { SaveBundle } from '@thoross/fm-squad-planner-shared'
  import {
    SUCCESSOR_UP_TO,
    depthRisk,
    formationSlice,
    groupByPosition,
    type Finding,
    type Severity,
  } from './depth-risk.ts'

  let { save, formationId }: { save: SaveBundle; formationId: string } = $props()

  const findings = $derived(depthRisk(formationSlice(save, formationId)))
  const grouped = $derived(groupByPosition(findings))
  const codes = $derived(new Map(save.formation_positions.map((p) => [p.id, p.slot_code])))
  const names = $derived(new Map(save.players.map((p) => [p.id, p.name])))

  /** Each label ends in its own space: the finding follows in a span of its own. */
  const SEVERITY: Record<Severity, string> = {
    critical: 'Critical: ',
    warning: 'Warning: ',
    note: 'Note: ',
  }

  const TONE: Record<Severity, string> = {
    critical: 'col-start-2 text-destructive',
    warning: 'col-start-2',
    note: 'col-start-2 text-muted-foreground',
  }

  const UNAVAILABLE = {
    loaned_out: 'is loaned out',
    injured: 'is injured',
    long_term_absent: 'is out long-term',
  } as const

  const others = (count: number) => (count === 1 ? '1 other is' : `${count} others are`)

  function text(finding: Finding): string {
    const name = (id: string) => names.get(id)!
    switch (finding.kind) {
      case 'no_players':
        return 'Nobody is assigned.'
      case 'all_loaned_out':
        return 'Everyone assigned is loaned out.'
      case 'no_backup':
        return finding.loaned_out_count === 0
          ? `No backup for ${name(finding.player_id)}.`
          : `No backup for ${name(finding.player_id)}: ${others(finding.loaned_out_count)} loaned out.`
      case 'first_choice_unavailable':
        return `First choice ${name(finding.player_id)} ${UNAVAILABLE[finding.reason]}.`
      case 'no_successor':
        return `${name(finding.player_id)} is ${finding.age}, and nobody ${SUCCESSOR_UP_TO} or under is behind them.`
      case 'ability_drop_off':
        return `${name(finding.backup_id)}, the best backup, is ${finding.difference}★ below ${name(finding.player_id)}.`
      case 'backup_not_comparable':
        return `${name(finding.backup_id)}, the best backup, is youth-scaled, so can’t be compared with ${name(finding.player_id)}.`
    }
  }
</script>

<section aria-labelledby="depth-risk-heading" class="grid gap-2">
  <h2 id="depth-risk-heading" class="text-sm font-semibold">Depth risk</h2>
  {#if findings.length === 0}
    <p class="text-sm text-muted-foreground">No depth risks in this formation.</p>
  {:else}
    <dl class="grid gap-1.5 text-sm">
      {#each grouped as [positionId, group] (positionId)}
        <div class="grid grid-cols-[3rem_1fr] gap-x-2">
          <dt class="font-mono text-xs leading-5 font-semibold">{codes.get(positionId)}</dt>
          {#each group as finding (finding.key)}
            <dd class={TONE[finding.severity]}>
              <span class="font-semibold">{SEVERITY[finding.severity]}</span><span
                >{text(finding)}</span
              >
            </dd>
          {/each}
        </div>
      {/each}
    </dl>
  {/if}
</section>
