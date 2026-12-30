<!-- The account button: round, always last in the shell header. It shows the
     account's initials and is named in full. Spread a menu trigger's props
     onto it, or give it an `href`. Children stand in for the initials. A link
     misses the 44px hit area ShellHeader gives its buttons on a phone, so it
     carries its own. -->
<script lang="ts">
  import { Button, type ButtonProps } from '#lib/components/ui/button/index.ts'

  let {
    initials,
    label = 'Account',
    children,
    ...rest
  }: Omit<ButtonProps, 'variant' | 'size' | 'wrap'> & {
    /** One or two letters. */
    initials: string
    label?: string
  } = $props()
</script>

<Button
  variant="outline"
  size="icon-sm"
  class="rounded-full max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-[9px] max-sm:min-h-0"
  aria-label={label}
  {...rest}
>
  {#if children}{@render children()}{:else}{`${initials}`}{/if}
</Button>
