<script lang="ts">
  import type { Season } from '@thoross/fm-squad-planner-shared'
  import { Select, type SelectOption } from '@thoross/fm-squad-planner-design-system'

  let {
    seasonOptions,
    season,
    past,
    onpick,
  }: {
    seasonOptions: readonly SelectOption[]
    season: Pick<Season, 'id' | 'label'>
    past: boolean
    onpick: (key: string | null) => void
  } = $props()
</script>

<div class="mb-4 flex flex-wrap items-end gap-4">
  <div class="w-40">
    <Select
      id="season"
      label="Season"
      options={seasonOptions}
      required
      bind:value={() => season.id, (key) => onpick(key)}
    />
  </div>
  {#if past}
    <p class="pb-1.5 text-sm font-medium text-muted-foreground">
      {`Viewing ${season.label}, a past season`}
    </p>
  {/if}
</div>
