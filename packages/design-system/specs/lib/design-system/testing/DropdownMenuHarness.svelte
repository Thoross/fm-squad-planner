<script lang="ts">
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts'

  let { extra = 0 }: { extra?: number } = $props()
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger>Menu</DropdownMenu.Trigger>
  <DropdownMenu.Content>
    <DropdownMenu.Item>Item</DropdownMenu.Item>
    <DropdownMenu.CheckboxItem>Checkbox</DropdownMenu.CheckboxItem>
    <DropdownMenu.RadioGroup value="radio">
      <DropdownMenu.RadioItem value="radio">Radio</DropdownMenu.RadioItem>
    </DropdownMenu.RadioGroup>
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger>Submenu</DropdownMenu.SubTrigger>
      <DropdownMenu.SubContent>
        <DropdownMenu.Item>Inside</DropdownMenu.Item>
      </DropdownMenu.SubContent>
    </DropdownMenu.Sub>
    {#each { length: extra }, i (i)}
      <DropdownMenu.Item>Extra {i + 1}</DropdownMenu.Item>
    {/each}
  </DropdownMenu.Content>
</DropdownMenu.Root>
