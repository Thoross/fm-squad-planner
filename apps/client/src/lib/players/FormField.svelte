<!-- One field of the create form: the wrapper a refused save looks for to move
     focus, the field's error styling, and its errors underneath. The control
     is given the error state to put on itself, so a screen reader reads the
     error with it (ADR 0006 §6). -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import * as Field from '@thoross/fm-squad-planner-design-system/ui/field'
  import type { ErrorState } from '@thoross/fm-squad-planner-design-system'

  let {
    field,
    errors,
    class: className,
    children,
  }: {
    /** The field's key, which a refused save finds it by. */
    field: string
    /** The messages to show under the control, each once. */
    errors: readonly string[]
    class?: string
    children: Snippet<[ErrorState]>
  } = $props()

  const id = $props.id()
  const errorId = `${id}-error`
  const invalid = $derived(errors.length > 0)
  const errorState: ErrorState = $derived({
    'aria-invalid': invalid || undefined,
    'aria-describedby': invalid ? errorId : undefined,
  })
</script>

<Field.Field data-field={field} data-invalid={invalid || undefined} class={className}>
  {@render children(errorState)}
  <Field.Error id={errorId} errors={errors.map((message) => ({ message }))} />
</Field.Field>
