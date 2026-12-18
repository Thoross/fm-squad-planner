// The registration row opens the Registration screen on the active season
// (ADR 0024 §2), even when the screen is already open on a past one. The row
// asks here, and the screen, whose picker is local to it (ADR 0009 §4), goes
// back to the active season each time.
let requests = $state(0)

export const registrationRequests = {
  get count(): number {
    return requests
  },
}

export function openRegistration(): void {
  requests += 1
}
