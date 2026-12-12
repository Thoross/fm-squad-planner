<!-- A registration tag beside a player's name, after the flag (client ADR 0024
     §3): `U21`, `F`, `F?`, `age?`, or exempt reasons joined with `·`
     (`U21·Yth`). The app supplies its full meaning, which is the accessible
     name and the tooltip. Anything with `?` is unknown, so it is dashed. -->
<script lang="ts">
  let { text, meaning }: { text: string; meaning: string } = $props()

  const unknown = $derived(text.includes('?'))
</script>

<span
  data-slot="tag"
  data-unknown={unknown ? '' : undefined}
  role="img"
  aria-label={meaning}
  title={meaning}
  class={[
    'inline-block shrink-0 rounded-sm border border-input px-1 text-2xs leading-[14px] font-semibold tracking-[0.02em] whitespace-nowrap',
    unknown ? 'border-dashed bg-transparent' : 'bg-secondary',
  ]}
>
  {`${text}`}
</span>
