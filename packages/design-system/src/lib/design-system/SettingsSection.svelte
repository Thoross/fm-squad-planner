<!-- A settings section: its title and a sentence on what it governs in a
     narrow column, its controls beside them. Sections stack with a hairline
     between them, so a settings screen reads as one sheet rather than a pile
     of cards. Below `lg` the column folds above the controls. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cn } from '#lib/utils.ts'

  let {
    id,
    title,
    description,
    level = 2,
    class: className,
    children,
  }: {
    /** The section's id; its heading is `${id}-title`. */
    id: string
    title: string
    /** One sentence: what the section's settings apply to. */
    description?: string
    /** The heading level: 2 for a screen's sections, 3 inside a titled group. */
    level?: 2 | 3
    class?: string
    children: Snippet
  } = $props()

  const titleId = $derived(`${id}-title`)
</script>

<section
  {id}
  aria-labelledby={titleId}
  data-slot="settings-section"
  class={cn(
    'grid gap-x-8 gap-y-4 border-t border-border py-6 lg:grid-cols-[14rem_minmax(0,1fr)]',
    // The first section draws no rule above itself. In the mirror each component sits
    // in its own `display: contents` placeholder, so there it is the placeholder that
    // must be first.
    '[:not([data-fm])>&:first-child]:border-t-0 [:not([data-fm])>&:first-child]:pt-0',
    '[[data-fm]:first-child>&]:border-t-0 [[data-fm]:first-child>&]:pt-0',
    className,
  )}
>
  <div class="grid content-start gap-1">
    <svelte:element
      this={`h${level}`}
      id={titleId}
      class={['font-heading font-semibold', level === 2 ? 'text-lg' : 'text-md']}
    >
      {title}
    </svelte:element>
    {#if description}
      <p class="text-sm text-muted-foreground">{description}</p>
    {/if}
  </div>
  <div class="grid min-w-0 content-start gap-6">
    {@render children()}
  </div>
</section>
