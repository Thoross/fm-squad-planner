<!-- The club switcher's trigger: the club name, set as the context line sets
     it, with ▾ for a menu. Spread a menu trigger's props onto it. -->
<script lang="ts">
  import { Button, type ButtonProps } from '#lib/components/ui/button/index.ts'

  let {
    club,
    ...rest
  }: Omit<ButtonProps, 'children' | 'variant' | 'size' | 'wrap' | 'href'> & {
    club: string
  } = $props()
</script>

<!-- -ml-2.5 lines the name up with the page's content, past the button's
     padding; -mr-2 keeps the season as close as it sits to a plain club name. -->
<Button variant="ghost" size="sm" class="-mr-2 -ml-2.5 min-w-0 text-md font-semibold" {...rest}>
  <span class="truncate">{`${club}`}</span>
  <span aria-hidden="true">▾</span>
</Button>
