<!-- The account button: round, always last in the shell header. It shows the
     account's initials and is named in full. Spread a menu trigger's props
     onto it. -->
<script lang="ts">
  import { Button, type ButtonProps } from '#lib/components/ui/button/index.ts'

  let {
    initials,
    label = 'Account',
    ...rest
  }: Omit<ButtonProps, 'children' | 'variant' | 'size' | 'wrap' | 'href'> & {
    /** One or two letters. */
    initials: string
    label?: string
  } = $props()
</script>

<Button variant="outline" size="icon-sm" class="rounded-full" aria-label={label} {...rest}>
  {`${initials}`}
</Button>
