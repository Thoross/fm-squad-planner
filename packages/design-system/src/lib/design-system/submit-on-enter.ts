// Enter on a control with no implicit submission (a slider, a checkbox)
// submits the surrounding form, as Enter in a text field would (ADR 0006 §4).

/** Submit the form around the event's target on Enter. Returns whether it did. */
export function submitOnEnter(event: KeyboardEvent): boolean {
  if (event.key !== 'Enter') {
    return false
  }
  event.preventDefault()
  ;(event.currentTarget as Element).closest('form')?.requestSubmit()
  return true
}
