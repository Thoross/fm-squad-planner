// The words for depth-risk findings, shared by the Depth risk card and the
// pitch's badges (ADR 0029 §4). The module itself stays free of copy (ADR 0012
// §7): this reads its typed findings and the names the screen looks up.
import type { DepthSeverity } from '@thoross/fm-squad-planner-design-system'
import { SUCCESSOR_UP_TO, type Finding, type Severity } from './depth-risk.ts'

export const SEVERITY_WORD: Record<Severity, string> = {
  critical: 'Critical',
  warning: 'Warning',
  note: 'Note',
}

const UNAVAILABLE = {
  loaned_out: 'is loaned out',
  injured: 'is injured',
  long_term_absent: 'is out long-term',
} as const

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const others = (count: number) => (count === 1 ? '1 other is' : `${count} others are`)

/** One finding in one sentence, the players named through `name`. */
export function findingText(finding: Finding, name: (playerId: string) => string): string {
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

/** The worst severity among one position's findings, which come worst first. */
export const worstOf = (findings: readonly Finding[]): DepthSeverity =>
  findings[0]?.severity ?? 'none'

/**
 * A position's badge, read aloud: `2 deep, no issues`, or every finding worst
 * first, `Warning: No backup for Alan Able.`
 */
export function badgeLabel(
  findings: readonly Finding[],
  cover: number,
  name: (playerId: string) => string,
): string {
  return findings.length === 0
    ? `${cover} deep, no issues`
    : findings.map((f) => `${SEVERITY_WORD[f.severity]}: ${findingText(f, name)}`).join(' ')
}

/** `1 critical`, `3 warnings`, `1 note`: each severity there is, worst first. */
function tally(findings: readonly Finding[]): string[] {
  const of = (severity: Severity) => findings.filter((f) => f.severity === severity).length
  return [
    count(of('critical'), 'critical', 'critical'),
    count(of('warning'), 'warning', 'warnings'),
    count(of('note'), 'note', 'notes'),
  ].filter((part) => !part.startsWith('0 '))
}

/**
 * The Depth risk card's summary, as Figma words it: `1 critical · 3 warnings ·
 * 1 note. 5 positions have no risk. Select a finding to open its position.`
 */
export function riskSummary(findings: readonly Finding[], positions: number): string {
  if (findings.length === 0) {
    return 'No depth risks in this formation.'
  }
  const safe = positions - new Set(findings.map((f) => f.formation_position_id)).size
  return [
    `${tally(findings).join(' · ')}.`,
    safe > 0 && `${count(safe, 'position has', 'positions have')} no risk.`,
    'Select a finding to open its position.',
  ]
    .filter(Boolean)
    .join(' ')
}

/**
 * The pitch toolbar's status line, as Figma words it (FA 17): `4-4-2 · 10 of
 * 11 covered · 1 critical · 3 warnings · 1 note`, or `4-4-2 · 11 positions ·
 * none filled` while nobody is placed.
 */
export function pitchSummary(
  name: string,
  positions: number,
  filled: number,
  findings: readonly Finding[],
): string {
  if (filled === 0) {
    return `${name} · ${positions} positions · none filled`
  }
  return [`${name} · ${filled} of ${positions} covered`, ...tally(findings)].join(' · ')
}
