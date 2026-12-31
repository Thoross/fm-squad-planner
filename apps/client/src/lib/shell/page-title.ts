// Every page's title, by route. The root layout sets it, not the page: a layout
// can hold its page back, and SvelteKit announces the title as soon as it has
// navigated, so a title inside the page would come too late (sc-217).
const TITLES: Record<string, string> = {
  '/(account)/account': 'Account',
  '/(account)/saves': 'Saves',
  '/(app)': 'Depth chart',
  '/(app)/budget': 'Budget',
  '/(app)/import': 'Import',
  '/(app)/registration': 'Registration',
  '/(app)/settings': 'Save settings',
  '/(app)/squad': 'Squad',
  '/(app)/statistics': 'Squad statistics',
  '/(app)/transfers': 'Transfers',
  '/auth/callback': 'Signing in',
  '/new': 'Set up your save',
}

const APP = 'FM Squad Planner'

/** The document title for a route, or the app's name alone where nothing matched. */
export const pageTitle = (routeId: string | null): string => {
  const title = routeId === null ? undefined : TITLES[routeId]
  return title === undefined ? APP : `${title} · ${APP}`
}
