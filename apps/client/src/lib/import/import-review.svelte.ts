// What the shell knows of the import page (ADR 0014 §2, ADR 0025 §7). The review
// itself stays on that page.

export const importReview = $state({
  /** A review is open, and leaving asks first. Set to `false` to leave without asking. */
  guarded: false,
  /** What *Discard* goes on to, instead of the navigation it stopped. */
  onDiscard: null as (() => unknown) | null,
})
