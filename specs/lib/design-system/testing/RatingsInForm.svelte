<!-- Both rating fields inside a form, as the create form and the import review
     place them. The bound values are written out so a spec can read them. -->
<script lang="ts">
  import type { CurrentAbilityScale } from '@thoross/fm-squad-planner-shared'
  import CurrentAbilityField from '#lib/design-system/CurrentAbilityField.svelte'
  import PotentialField from '#lib/design-system/PotentialField.svelte'

  type Values = {
    stars: number | null
    scale: CurrentAbilityScale
    floor: number | null
    ceiling: number | null
  }

  let { initial = {}, onsubmit = () => {} }: { initial?: Partial<Values>; onsubmit?: () => void } =
    $props()

  // svelte-ignore state_referenced_locally
  const values: Values = $state({
    stars: null,
    scale: 'first_team',
    floor: null,
    ceiling: null,
    ...initial,
  })
</script>

<form
  onsubmit={(event) => {
    event.preventDefault()
    onsubmit()
  }}
>
  <button type="button">Before</button>
  <CurrentAbilityField bind:stars={values.stars} bind:scale={values.scale} />
  <PotentialField bind:floor={values.floor} bind:ceiling={values.ceiling} />
  <button type="button">After</button>
  <output data-testid="values">{JSON.stringify(values)}</output>
</form>
