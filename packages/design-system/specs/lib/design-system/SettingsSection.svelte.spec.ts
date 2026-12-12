// A settings section: a titled region whose heading level says its scope, with
// an optional sentence on what it governs, and its controls beside them.
import { page } from 'vite-plus/test/browser'
import { createRawSnippet } from 'svelte'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import SettingsSection from '#lib/design-system/SettingsSection.svelte'

const children = createRawSnippet(() => ({ render: () => '<p>The controls</p>' }))

describe('a settings section', () => {
  it('is a region named by an h2, with its description and controls', async () => {
    await render(SettingsSection, {
      id: 'save',
      title: 'Save',
      description: 'Applies to every club and season in this save.',
      children,
    })

    const region = page.getByRole('region', { name: 'Save' })
    await expect.element(region).toHaveAttribute('id', 'save')
    await expect
      .element(page.getByRole('heading', { level: 2, name: 'Save' }))
      .toHaveAttribute('id', 'save-title')
    await expect
      .element(region.getByText('Applies to every club and season in this save.'))
      .toBeVisible()
    await expect.element(region.getByText('The controls')).toBeVisible()
  })

  it('takes an h3 inside a scoped group, and needs no description', async () => {
    await render(SettingsSection, {
      id: 'limits',
      title: 'Registration limits',
      level: 3,
      children,
    })

    await expect
      .element(page.getByRole('heading', { level: 3, name: 'Registration limits' }))
      .toBeVisible()
    expect(document.querySelectorAll('#limits p').length).toBe(1)
  })
})
