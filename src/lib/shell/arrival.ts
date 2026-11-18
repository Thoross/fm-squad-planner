// `/new`'s *Custom…* lands on the depth chart with the grid dialog open (ADR
// 0019 §6). Routes never carry it (ADR 0009 §1), so setup asks here, and the
// depth chart takes the request once as it opens.
let requested = false

export function openGridOnArrival(): void {
  requested = true
}

/** Whether the grid dialog should open now. Asking clears the request. */
export function takeGridOnArrival(): boolean {
  const open = requested
  requested = false
  return open
}
