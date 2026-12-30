<!-- PROTOTYPE: flips layouts (← →) and states. Not part of the design. `h` hides
     it for a clean capture. -->
<script lang="ts">
  import { STATES, VARIANTS, type State, type Variant } from './states.ts'

  let {
    variant,
    state: at,
    show,
  }: { variant: Variant; state: State; show: (variant: Variant, state: State) => void } = $props()

  let hidden = $state(false)

  const step = <T extends string>(all: Record<T, string>, from: T, by: number): T => {
    const keys = Object.keys(all) as T[]
    return keys[(keys.indexOf(from) + by + keys.length) % keys.length]!
  }

  const onkeydown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement
    if (target.closest?.('input, textarea, select, [contenteditable]')) {
      return
    }
    if (event.metaKey || event.ctrlKey || event.altKey) {
      return
    }
    if (event.key === 'h') {
      hidden = !hidden
    }
    if (event.key === 'ArrowLeft') {
      show(step(VARIANTS, variant, -1), at)
    }
    if (event.key === 'ArrowRight') {
      show(step(VARIANTS, variant, 1), at)
    }
  }
</script>

<svelte:window {onkeydown} />

{#if !hidden}
  <div
    class="rounded-2xl pointer-events-auto fixed bottom-3 left-1/2 z-[100] flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 bg-fuchsia-800 px-3 py-1 text-xs text-white shadow-lg [&_button]:size-8"
  >
    <span class="flex items-center">
      <button
        type="button"
        aria-label="Previous layout"
        onclick={() => show(step(VARIANTS, variant, -1), at)}
      >
        ←
      </button>
      <span class="w-36 text-center">{variant} — {VARIANTS[variant]}</span>
      <button
        type="button"
        aria-label="Next layout"
        onclick={() => show(step(VARIANTS, variant, 1), at)}
      >
        →
      </button>
    </span>
    <span class="flex items-center">
      <button
        type="button"
        aria-label="Previous state"
        onclick={() => show(variant, step(STATES, at, -1))}
      >
        ‹
      </button>
      <select
        aria-label="State"
        class="h-8 w-52 bg-fuchsia-800"
        value={at}
        onchange={(event) => show(variant, event.currentTarget.value as State)}
      >
        {#each Object.entries(STATES) as [key, name] (key)}
          <option value={key}>{name}</option>
        {/each}
      </select>
      <button
        type="button"
        aria-label="Next state"
        onclick={() => show(variant, step(STATES, at, 1))}
      >
        ›
      </button>
    </span>
  </div>
{/if}
