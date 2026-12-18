<!-- The club switcher's trigger: an outline "Clubs…" button after the club
     and season on the context line, as Figma's header draws it. Spread a
     menu trigger's props onto it. -->
<script lang="ts">
  import { Button, type ButtonProps } from '#lib/components/ui/button/index.ts'

  let { ...rest }: Omit<ButtonProps, 'children' | 'variant' | 'size' | 'wrap' | 'href'> = $props()
</script>

<Button variant="outline" size="sm" {...rest}>Clubs…</Button>
