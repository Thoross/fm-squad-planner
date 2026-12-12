import { page } from 'vite-plus/test/browser'

/** The control with exactly this accessible name and role. */
export const named = (role: Parameters<typeof page.getByRole>[0], name: string) =>
  page.getByRole(role, { name, exact: true })
