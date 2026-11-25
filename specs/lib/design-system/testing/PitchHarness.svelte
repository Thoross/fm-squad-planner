<script lang="ts">
  import Pitch from '#lib/design-system/Pitch.svelte'
  import PitchLine from '#lib/design-system/PitchLine.svelte'
  import PositionCard from '#lib/design-system/PositionCard.svelte'

  let { empty = false }: { empty?: boolean } = $props()
</script>

{#if empty}
  <Pitch aria-label="Bare pitch" />
  <Pitch aria-label="Empty lines"><PitchLine /></Pitch>
{:else}
  <Pitch aria-label="Pitch">
    <PitchLine>
      <PositionCard code="ST" band="attack" badgeLabel="1 deep, no issues" cover={1} />
    </PitchLine>
    <PitchLine>
      <PositionCard code="DL" band="defence" badgeLabel="2 deep" cover={2} />
      <PositionCard code="DCL" band="defence" badgeLabel="2 deep" cover={2} />
      <PositionCard code="DCR" band="defence" badgeLabel="2 deep" cover={2} />
      <PositionCard code="DR" band="defence" badgeLabel="2 deep" cover={2} />
    </PitchLine>
  </Pitch>
{/if}
