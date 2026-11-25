<!-- The status pill on a position card and a depth-risk finding (client ADR
     0029 §4). It shows the available cover when nothing is wrong, and
     otherwise the worst severity's symbol: `0` critical (a critical position
     never has cover), `!` warning, `i` note. The app writes the accessible
     name, which reads every finding worst first, so the state never rests on
     colour. -->
<script lang="ts" module>
  /** The worst finding at a position, or `none`. */
  export type DepthSeverity = 'none' | 'critical' | 'warning' | 'note'
</script>

<script lang="ts">
  let {
    severity = 'none',
    cover = 0,
    label,
  }: {
    severity?: DepthSeverity
    /** Players in the position who aren't loaned out. Shown only with no finding. */
    cover?: number
    /** The badge's accessible name and tooltip: "2 deep, no issues", "Critical: nobody available at GK". */
    label: string
  } = $props()

  const SYMBOL: Record<Exclude<DepthSeverity, 'none'>, string> = {
    critical: '0',
    warning: '!',
    note: 'i',
  }
</script>

<span
  data-slot="depth-badge"
  data-severity={severity}
  role="img"
  aria-label={label}
  title={label}
  class={[
    'inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full border px-[7px] text-xs leading-4 font-bold tabular-nums',
    severity === 'none' && 'border-input bg-background text-foreground',
    severity === 'critical' && 'border-destructive bg-destructive text-background',
    severity === 'warning' && 'border-warning-edge bg-warning text-warning-foreground',
    severity === 'note' && 'border-input bg-secondary text-foreground',
  ]}
>
  {severity === 'none' ? `${cover}` : SYMBOL[severity]}
</span>
