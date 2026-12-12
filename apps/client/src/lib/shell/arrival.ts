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

// A committed import lands on `/squad` with its result notice (ADR 0014 §8),
// handed over here for the same reason.
let notice: string | null = null

export function showNoticeOnArrival(text: string): void {
  notice = text
}

/** The notice to show now, or `null`. Asking clears it. */
export function takeNoticeOnArrival(): string | null {
  const text = notice
  notice = null
  return text
}
