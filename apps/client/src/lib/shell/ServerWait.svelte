<!-- What a wait on a read from the API says (ADR 0025 §6). After 1.5 s it owns
     up to a server that has to wake. Mount it as the read starts. -->
<script lang="ts" module>
  const SLOW_AFTER_MS = 1_500
</script>

<script lang="ts">
  let { waiting }: { waiting: string } = $props()

  let slow = $state(false)

  $effect(() => {
    const timer = setTimeout(() => (slow = true), SLOW_AFTER_MS)
    return () => clearTimeout(timer)
  })
</script>

<p class="text-sm text-muted-foreground" role="status">
  {slow ? 'Waking up the server — this can take a few seconds' : waiting}
</p>
