<!-- A formation position's code, as FM spells it ("DL", "MCR", "GK"), in its
     line's band colour. The code is the text, so the colour is never the only
     cue. -->
<script lang="ts" module>
  /** The pitch's four lines. */
  export type Band = 'keeper' | 'defence' | 'midfield' | 'attack'
</script>

<script lang="ts">
  let { code, band }: { code: string; band: Band } = $props()
</script>

<span
  data-slot="slot-chip"
  data-band={band}
  class="inline-block shrink-0 rounded-sm border-[1.5px] bg-background px-1.5 py-px text-xs leading-4 font-semibold"
  style:color={`var(--band-${band})`}
  style:border-color={`var(--band-${band})`}
>
  {`${code}`}
</span>
