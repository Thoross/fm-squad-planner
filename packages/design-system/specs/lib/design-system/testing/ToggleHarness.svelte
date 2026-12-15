<script lang="ts">
  import { Toggle } from '#lib/components/ui/toggle/index.ts'

  let { pressed = false, check = false }: { pressed?: boolean; check?: boolean } = $props()
</script>

<Toggle variant="outline" size="sm" {pressed} {check}>Sell</Toggle>
