import type { Locator } from 'vite-plus/test/browser'

/** The addon texts in the input group around `input`, in order. */
export const addonsOf = (input: Locator): (string | null)[] =>
  [
    ...input
      .element()
      .closest('[data-slot="input-group"]')!
      .querySelectorAll('[data-slot="input-group-addon"]'),
  ].map((addon) => addon.textContent)
