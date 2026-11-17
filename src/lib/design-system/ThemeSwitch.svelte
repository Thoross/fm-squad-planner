<!-- The theme switch (spec story 172): System, Light or Dark, as one radio
     group. Drawn in currentColor on the header's chrome; the picked segment
     knocks its label out to the chrome background. -->
<script lang="ts">
  import { THEME_CHOICES, applyTheme, keptTheme, type ThemeChoice } from './theme.ts'

  const LABELS: Record<ThemeChoice, string> = { system: 'System', light: 'Light', dark: 'Dark' }

  let choice = $state(keptTheme())

  function pick(next: ThemeChoice): void {
    choice = next
    applyTheme(next)
  }
</script>

<fieldset class="theme">
  <legend class="visually-hidden">Theme</legend>
  <!-- The value is spread so the compiled radio has no branch that only its
       first render takes. -->
  {#each THEME_CHOICES as option (option)}
    <label>
      <input
        type="radio"
        name="theme"
        {...{ value: option }}
        checked={choice === option}
        onchange={() => pick(option)}
      />
      <span>{LABELS[option]}</span>
    </label>
  {/each}
</fieldset>

<style>
  .theme {
    display: inline-flex;
    margin: 0;
    padding: 0;
    border: 1px solid currentColor;
    border-radius: var(--radius-sm);
    overflow: hidden;
    font-size: var(--text-xs);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  label {
    position: relative;
    padding: var(--space-0) var(--space-2);
    cursor: pointer;
  }
  label + label {
    border-left: 1px solid currentColor;
  }
  input {
    position: absolute;
    opacity: 0;
  }
  label:has(input:checked) {
    background: currentColor;
  }
  label:has(input:checked) span {
    /* Knocked out of the filled segment: the chrome's own background. */
    color: var(--chrome-bg);
  }
  label:has(input:focus-visible) {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
</style>
