<!-- The roles and depth of the position the chart's cursor is on (ADR 0007,
     Consequences; spec story 69). Each role is the one select over the
     position group's roles alone, keyed `<group>::<name>` (ADR 0005 §3), and
     clearable. Depth is how many slots the chart draws: lowering it below the
     filled ranks drops those players off the bottom, still in the squad. -->
<script lang="ts">
  import type { FormationPosition } from '@thoross/fm-squad-planner-shared'
  import {
    inPossessionRolesOf,
    outOfPossessionRolesOf,
  } from '@thoross/fm-squad-planner-shared/catalogue'
  import { Button } from '@thoross/fm-squad-planner-design-system/ui/button'
  import { Select } from '@thoross/fm-squad-planner-design-system'
  import { MAX_DEPTH } from './place.ts'
  import { roleKey, type RoleKind } from './operations.ts'

  let {
    position,
    onrole,
    ondepth,
  }: {
    position: FormationPosition
    onrole: (kind: RoleKind, key: string | null) => void
    ondepth: (depth: number) => void
  } = $props()

  const group = $derived(position.position_group)
  const keyOf = (name: string | null) => (name === null ? null : roleKey(group, name))
  const optionsOf = (names: readonly string[]) =>
    names.map((name) => ({ key: roleKey(group, name), label: name }))
</script>

<section
  aria-labelledby="position-settings-title"
  class="grid gap-3 rounded-lg border border-border p-3"
>
  <h2 id="position-settings-title" class="text-sm font-semibold">
    {`${position.slot_code} · ${group}`}
  </h2>
  <div class="grid gap-3 sm:grid-cols-2">
    <Select
      id="in-possession-role"
      label="In-possession role"
      options={optionsOf(inPossessionRolesOf(group))}
      bind:value={
        () => keyOf(position.in_possession_role), (key) => onrole('in_possession_role', key)
      }
    />
    <Select
      id="out-of-possession-role"
      label="Out-of-possession role"
      options={optionsOf(outOfPossessionRolesOf(group))}
      bind:value={
        () => keyOf(position.out_of_possession_role), (key) => onrole('out_of_possession_role', key)
      }
    />
  </div>
  <div class="flex items-center gap-2" role="group" aria-labelledby="depth-label">
    <span id="depth-label" class="text-sm">Depth</span>
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="Fewer slots"
      disabled={position.depth <= 1}
      onclick={() => ondepth(position.depth - 1)}>−</Button
    >
    <output class="w-6 text-center text-sm tabular-nums" aria-live="off">{position.depth}</output>
    <Button
      variant="outline"
      size="icon-sm"
      aria-label="More slots"
      disabled={position.depth >= MAX_DEPTH}
      onclick={() => ondepth(position.depth + 1)}>+</Button
    >
  </div>
</section>
