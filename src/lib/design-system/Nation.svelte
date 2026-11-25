<!-- A nation, shown anywhere (ADR 0013 §6). Full size is the flag and the name,
     for selects and forms. Dense is the flag and FIFA's trigramme, for the
     squad table and similar: the pair is one image whose accessible name and
     tooltip are the full name. -->
<script lang="ts">
  import { nationOf, type NationCode } from '@thoross/fm-squad-planner-shared/catalogue'
  import Flag from './Flag.svelte'

  let { code, dense = false }: { code: NationCode; dense?: boolean } = $props()

  const nation = $derived(nationOf(code))
</script>

{#if nation === undefined}
  <!-- Not a code the catalogue holds: the code is all there is to show. -->
  <span data-slot="nation">{code}</span>
{:else}
  <span
    data-slot="nation"
    class="inline-flex items-center gap-1.5"
    role={dense ? 'img' : undefined}
    aria-label={dense ? nation.name : undefined}
    title={dense ? nation.name : undefined}
  >
    <Flag code={nation.code} decorative />
    <span>{dense ? nation.short : nation.name}</span>
  </span>
{/if}
