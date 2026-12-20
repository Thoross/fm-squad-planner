<!-- An icon from the design's set, by its Figma `Name`. Names, not Lucide
     components, so the set is closed and the Figma Icon component set can
     hold a variant for every one: a new icon is a line in ICONS and a variant
     in Figma. Its colour is `currentColor`, so the parent's text colour (or a
     token class) sets it; Figma's `Theme` variant comes from the tokens.
     Decorative unless given a `label`. -->
<script lang="ts" module>
  import ArrowRightIcon from '@lucide/svelte/icons/arrow-right'
  import CalendarIcon from '@lucide/svelte/icons/calendar'
  import CheckIcon from '@lucide/svelte/icons/check'
  import ChevronDownIcon from '@lucide/svelte/icons/chevron-down'
  import CircleQuestionMarkIcon from '@lucide/svelte/icons/circle-question-mark'
  import MonitorIcon from '@lucide/svelte/icons/monitor'
  import MoonIcon from '@lucide/svelte/icons/moon'
  import SunIcon from '@lucide/svelte/icons/sun'
  import XIcon from '@lucide/svelte/icons/x'

  const ICONS = {
    'arrow-right': ArrowRightIcon,
    calendar: CalendarIcon,
    check: CheckIcon,
    'chevron-down': ChevronDownIcon,
    'circle-question-mark': CircleQuestionMarkIcon,
    monitor: MonitorIcon,
    moon: MoonIcon,
    sun: SunIcon,
    x: XIcon,
  }

  /** Every name the design system draws, as in Figma's Icon `Name` variant. */
  export type IconName = keyof typeof ICONS

  /** `sm` is the status marker's 14px; `md` is 16px, Lucide's size in a button. */
  export type IconSize = 'sm' | 'md'
  const PIXELS: Record<IconSize, number> = { sm: 14, md: 16 }
</script>

<script lang="ts">
  import type { ClassValue } from 'svelte/elements'

  let {
    name,
    size = 'md',
    label,
    class: className,
  }: {
    name: IconName
    size?: IconSize
    /** An accessible name; without one the icon is decorative. */
    label?: string
    class?: ClassValue
  } = $props()

  const Lucide = $derived(ICONS[name])
</script>

<Lucide
  size={PIXELS[size]}
  class={['shrink-0', className]}
  data-icon={name}
  role={label ? 'img' : undefined}
  aria-label={label}
  aria-hidden={label ? undefined : 'true'}
/>
