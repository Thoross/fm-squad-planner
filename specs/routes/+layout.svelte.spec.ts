import { page } from 'vitest/browser'
import { createRawSnippet } from 'svelte'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import Layout from '../../src/routes/+layout.svelte'

describe('the root layout', () => {
  it('renders the page inside it', async () => {
    const children = createRawSnippet(() => ({ render: () => '<p>The page itself</p>' }))

    render(Layout, { children, params: {}, data: {} })

    await expect.element(page.getByText('The page itself')).toBeVisible()
  })

  it('gives the document the app icon', () => {
    const children = createRawSnippet(() => ({ render: () => '<p></p>' }))

    render(Layout, { children, params: {}, data: {} })

    expect(document.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toMatch(
      /favicon.*\.svg/,
    )
  })
})
