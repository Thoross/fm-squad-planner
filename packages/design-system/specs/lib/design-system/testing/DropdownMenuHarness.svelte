<script lang="ts">
  import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts'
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
  </DropdownMenu.Content>
</DropdownMenu.Root>
