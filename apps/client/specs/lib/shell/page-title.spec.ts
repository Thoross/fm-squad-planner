import { describe, expect, it } from 'vite-plus/test'
import { pageTitle } from '#lib/shell/page-title.ts'

const routes = Object.keys(import.meta.glob('../../../src/routes/**/+page.svelte')).map((path) =>
  path.replace('../../../src/routes', '').replace('/+page.svelte', ''),
)

describe('pageTitle', () => {
  it('names the page, then the app', () => {
    expect(pageTitle('/(app)/statistics')).toBe('Squad statistics · FM Squad Planner')
  })

  it('is the app’s name alone where no route matched', () => {
    expect(pageTitle(null)).toBe('FM Squad Planner')
  })

  it.each(routes)('has a title for %s', (route) => {
    expect(pageTitle(route)).toMatch(/^.+ · FM Squad Planner$/)
  })
})
