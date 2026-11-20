<!-- The theme switch (spec story 172): one shadcn Button that cycles System,
     Light and Dark, its icon swapping in place. It sits on the header's
     always-navy chrome, so the header draws it inside a dark-theme region. -->
<script lang="ts">
  import type { Component } from 'svelte'
  import MonitorIcon from '@lucide/svelte/icons/monitor'
  import MoonIcon from '@lucide/svelte/icons/moon'
  import SunIcon from '@lucide/svelte/icons/sun'
  import { Button } from '#lib/components/ui/button/index.ts'
  import { THEME_CHOICES, applyTheme, keptTheme, type ThemeChoice } from './theme.ts'

  const THEMES: Record<ThemeChoice, { label: string; icon: Component }> = {
    system: { label: 'System', icon: MonitorIcon },
    light: { label: 'Light', icon: SunIcon },
    dark: { label: 'Dark', icon: MoonIcon },
  }

  let choice: ThemeChoice = $state(keptTheme())
  const next = $derived(THEME_CHOICES[(THEME_CHOICES.indexOf(choice) + 1) % THEME_CHOICES.length])

  function swap(): void {
    choice = next
    applyTheme(choice)
  }
</script>

<Button
  variant="ghost"
  size="icon-sm"
  class="relative overflow-hidden"
  aria-label={`Theme: ${THEMES[choice].label}`}
  title={`Switch to the ${THEMES[next].label.toLowerCase()} theme`}
  onclick={swap}
>
  <!-- All three icons stay in place; the current one turns in, the others
       turn out. -->
  {#each THEME_CHOICES as theme (theme)}
    {@const Icon = THEMES[theme].icon}
    <Icon
      data-theme-icon={theme}
      data-shown={theme === choice}
      aria-hidden="true"
      class="absolute transition-all duration-300 data-[shown=false]:scale-0 data-[shown=false]:-rotate-90 data-[shown=false]:opacity-0"
    />
  {/each}
</Button>
