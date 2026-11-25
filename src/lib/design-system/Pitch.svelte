<!-- The depth chart's pitch (client ADR 0029 §1): striped grass, its markings,
     and the formation's lines over them, attack at the top. Hold one
     PitchLine per line. The markings are a picture, so they are hidden; the
     app gives the pitch its name and its one Tab stop. The space between the
     lines grows on wide screens, and the penalty boxes are deep enough to hold
     the goalkeeper and the strikers. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import { cn } from '#lib/utils.ts'

  let {
    class: className,
    children,
    ...rest
  }: HTMLAttributes<HTMLDivElement> & { children?: Snippet } = $props()
</script>

<div data-slot="pitch" class={cn('pitch', className)} {...rest}>
  <div class="markings" aria-hidden="true">
    <span class="halfway"></span>
    <span class="circle"></span>
    <span class="box top"></span>
    <span class="arc top"></span>
    <span class="box bottom"></span>
    <span class="arc bottom"></span>
  </div>
  <div class="lines">{@render children?.()}</div>
</div>

<style>
  .pitch {
    --row-gap: 20px;
    --pad: var(--space-5);
    --box: 150px;
    position: relative;
    isolation: isolate;
    overflow: hidden;
    border: 1px solid var(--pitch-edge);
    border-radius: var(--radius-xl);
    background: repeating-linear-gradient(180deg, var(--pitch) 0 72px, var(--pitch-alt) 72px 144px);
    padding: var(--pad) var(--space-4);

    @media (min-width: 1200px) {
      --row-gap: 80px;
      --pad: 64px;
      --box: 184px;
    }
    @media (min-width: 1600px) {
      --row-gap: 104px;
      --pad: 80px;
      --box: 200px;
    }
  }
  .lines {
    position: relative;
    display: grid;
    row-gap: var(--row-gap);
  }
  .markings {
    position: absolute;
    inset: 0;
    pointer-events: none;

    & span {
      position: absolute;
      border: 2px solid var(--pitch-line);
    }
  }
  .halfway {
    inset-inline: 0;
    top: calc(50% - 1px);
    border-width: 2px 0 0 !important;
  }
  .circle {
    left: 50%;
    top: 50%;
    width: 140px;
    height: 140px;
    translate: -50% -50%;
    border-radius: 50%;
  }
  .box {
    inset-inline: 25%;
    height: var(--box);

    &.top {
      top: 0;
      border-top-width: 0 !important;
    }
    &.bottom {
      bottom: 0;
      border-bottom-width: 0 !important;
    }
  }
  /* The semicircle on each box's halfway side. */
  .arc {
    left: 50%;
    width: 160px;
    height: 40px;
    translate: -50% 0;

    &.top {
      top: var(--box);
      border-top-width: 0 !important;
      border-radius: 0 0 80px 80px / 0 0 40px 40px;
    }
    &.bottom {
      bottom: var(--box);
      border-bottom-width: 0 !important;
      border-radius: 80px 80px 0 0 / 40px 40px 0 0;
    }
  }
</style>
