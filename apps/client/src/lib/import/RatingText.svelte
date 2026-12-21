<!-- A rating in the review's tables (Figma's short form): the stars, then the
     text form beside them, which is also what a screen reader reads. -->
<script lang="ts">
  import { StarRow, type Rating } from '@thoross/fm-squad-planner-design-system'
  import { ratingDisplay } from '@thoross/fm-squad-planner-design-system/values'

  let { rating }: { rating: Rating } = $props()

  const shown = $derived(ratingDisplay(rating))
</script>

<span class="inline-flex items-center gap-1.5">
  <span aria-hidden="true" class="inline-flex"><StarRow halves={shown.halves} size="sm" /></span>
  <span>{shown.text}</span>
</span>
