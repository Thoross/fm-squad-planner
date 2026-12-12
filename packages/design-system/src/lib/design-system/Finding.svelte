<!-- One depth-risk finding in the banner above the pitch (client ADR 0029 §4):
     a wrapping outline button holding the severity's badge, the position in
     bold and one sentence. One row per finding. The app selects the position
     on click. -->
<script lang="ts">
  import { Button, type ButtonProps } from '#lib/components/ui/button/index.ts'
  import DepthBadge, { type DepthSeverity } from './DepthBadge.svelte'

  let {
    severity,
    position,
    text,
    ...rest
  }: Omit<ButtonProps, 'children' | 'variant' | 'size' | 'wrap' | 'href'> & {
    severity: Exclude<DepthSeverity, 'none'>
    /** The position's slot code, such as `DL`. */
    position: string
    /** One sentence: "No #2: nobody covers Rhys Fenwick." */
    text: string
  } = $props()

  const WORD: Record<typeof severity, string> = {
    critical: 'Critical',
    warning: 'Warning',
    note: 'Note',
  }
</script>

<Button variant="outline" wrap class="w-full items-start justify-start gap-2" {...rest}>
  <DepthBadge {severity} label={WORD[severity]} />
  <span class="pt-0.5"><strong>{`${position}`}</strong> {`${text}`}</span>
</Button>
