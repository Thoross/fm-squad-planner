// The registration row opens season settings on the active season (ADR 0024
// §2), even when season settings is already open on a past one. The row asks
// here, and season settings, whose picker is local to it (ADR 0009 §4), goes
// back to the active season each time.
let requests = $state(0)

export const seasonSettingsRequests = {
  get count(): number {
    return requests
  },
}

export function openSeasonSettings(): void {
  requests += 1
}
