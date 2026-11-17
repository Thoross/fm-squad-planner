<!-- The theme switch (spec story 172): System, Light or Dark, as a single
     toggle group (ADR 0027). It sits on the header's always-navy chrome, so
     the header draws it inside a dark-theme region. -->
<script lang="ts">
  import * as ToggleGroup from '#lib/components/ui/toggle-group/index.ts'
  import { THEME_CHOICES, applyTheme, keptTheme, type ThemeChoice } from './theme.ts'

  const LABELS: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' }

  let choice: ThemeChoice = $state(keptTheme())

  // A single toggle group lets its pressed item be pressed off, which would
  // leave no theme: ignore that.
  function pick(next: string): void {
    const found = THEME_CHOICES.find((option) => option === next)
    if (found === undefined) {
      return
    }
    choice = found
    applyTheme(found)
  }
</script>

<ToggleGroup.Root
  type="single"
  variant="outline"
  size="sm"
  bind:value={() => choice, pick}
  aria-label="Theme"
>
  <!-- The value is spread so the compiled item has no branch that only its
       first render takes. -->
  {#each THEME_CHOICES as option (option)}
    <ToggleGroup.Item {...{ value: option }}>{LABELS[option]}</ToggleGroup.Item>
  {/each}
</ToggleGroup.Root>
