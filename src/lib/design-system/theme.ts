// The theme override (spec story 172). The OS picks light or dark by default;
// a user's override is `data-theme` on <html>, kept per device in
// localStorage (a UI preference, not account data: ADR 0003 §9). app.html
// applies the kept choice before the first paint with the same key.

export type ThemeChoice = 'system' | 'light' | 'dark'

export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark']

/** The localStorage key. app.html's inline script reads the same one. */
export const THEME_KEY = 'theme'

/** The choice this device kept, or the system when none or storage is blocked. */
export function keptTheme(): ThemeChoice {
  try {
    const kept = localStorage.getItem(THEME_KEY)
    return kept === 'light' || kept === 'dark' ? kept : 'system'
  } catch {
    return 'system'
  }
}

/** Applies a choice to <html> and keeps it, if the browser lets us. */
export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement
  if (choice === 'system') {
    delete root.dataset.theme
  } else {
    root.dataset.theme = choice
  }
  try {
    if (choice === 'system') {
      localStorage.removeItem(THEME_KEY)
    } else {
      localStorage.setItem(THEME_KEY, choice)
    }
  } catch {
    // Blocked storage: the theme still applies for this visit.
  }
}
