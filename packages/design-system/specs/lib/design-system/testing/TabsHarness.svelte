<script lang="ts">
  import * as Tabs from '#lib/components/ui/tabs/index.ts'
</script>

<Tabs.Root value="442">
  <Tabs.List aria-label="Formations">
    <Tabs.Trigger value="442">4-4-2</Tabs.Trigger>
    <Tabs.Trigger value="4231">4-2-3-1</Tabs.Trigger>
    <Tabs.Trigger value="433">4-3-3</Tabs.Trigger>
  </Tabs.List>
  <Tabs.Content value="442">Four at the back, two up top.</Tabs.Content>
  <Tabs.Content value="4231">One up top.</Tabs.Content>
  <Tabs.Content value="433">Three up top.</Tabs.Content>
</Tabs.Root>
