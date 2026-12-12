// A control's error state, as a form hands it down: set on the element that
// takes focus, so a screen reader reads the error with the control.

export interface ErrorState {
  'aria-invalid'?: boolean
  /** The id of the error under the field. */
  'aria-describedby'?: string
}

/** Join description ids, skipping the absent ones; `undefined` when none is left. */
export function describedBy(...ids: (string | undefined)[]): string | undefined {
  return ids.filter(Boolean).join(' ') || undefined
}
