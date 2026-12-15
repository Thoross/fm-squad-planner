<!-- A registration tag beside a player's name, after the flag (client ADR 0024
     §3): `U21`, `F`, `F?`, `age?`, or exempt reasons joined with `·`
     (`U21·Yth`). The app supplies its full meaning, which is the accessible
     name and the tooltip. Anything with `?` is unknown, so it is dashed and
     unfilled whatever its tone.

     `tone` colours it by meaning from the status pill tokens: `error` (can't
     play: injured, absent), `info` (whose they are: on loan, loaned out),
     `success` (exempt), `attention` (counts as foreign). The text always
     says the same thing, so the colour only adds to it. -->
<script lang="ts" module>
  export type TagTone = 'neutral' | 'error' | 'info' | 'attention' | 'success'
</script>

<script lang="ts">
  let {
    text,
    meaning,
    tone = 'neutral',
  }: { text: string; meaning: string; tone?: TagTone } = $props()

  const unknown = $derived(text.includes('?'))

  const TONE: Record<TagTone, string> = {
    neutral: 'border-input bg-secondary',
    error: 'border-(--error) bg-(--pill-error-bg) text-(--pill-error-text)',
    info: 'border-(--pill-info-edge) bg-(--pill-info-bg) text-(--text)',
    attention: 'border-(--pill-attention-edge) bg-(--pill-info-bg) text-(--text)',
    success: 'border-(--pill-success-edge) bg-(--pill-success-bg) text-(--pill-success-text)',
  }
</script>

<span
  data-slot="tag"
  data-unknown={unknown ? '' : undefined}
  role="img"
  aria-label={meaning}
  title={meaning}
  class={[
    'inline-block shrink-0 rounded-sm border px-1 text-2xs leading-[14px] font-semibold tracking-[0.02em] whitespace-nowrap',
    unknown
      ? 'border-dashed border-(--border-strong) bg-transparent text-(--pill-neutral-text)'
      : TONE[tone],
  ]}
>
  {`${text}`}
</span>
