// The one select's country variant (ADR 0005 §3, ADR 0013) in real Chromium.
import { page, userEvent } from 'vite-plus/test/browser'
import { beforeEach, describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Harness from './testing/NationSelectHarness.svelte'
import { fetchedFlags, flagIn, forgetFetchedFlags } from './testing/flags.ts'

const box = () => page.getByRole('combobox', { name: 'Nationality' })
const value = () => page.getByTestId('value')
const options = () => page.getByRole('option')

/** The lower-cased codes of the flags the list's rows have asked for. */
const rowFlags = () =>
  [...document.querySelectorAll('[role="option"] img')].map((img) =>
    flagIn(img.getAttribute('src') ?? ''),
  )

const sorted = (codes: (string | undefined)[]) => codes.toSorted()

beforeEach(forgetFetchedFlags)

async function focused(props: { value?: string } = {}) {
  await render(Harness, { props })
  await userEvent.click(page.getByRole('textbox', { name: 'Before' }))
  await userEvent.tab()
  await expect.element(box()).toHaveFocus()
}

// First in the file: a flag an earlier test showed would come from the cache
// and never appear as a fetch.
describe('fetching the flags', () => {
  it('fetches none while closed, then exactly those in view', async () => {
    await render(Harness)
    await expect.element(box()).toBeVisible()
    expect(rowFlags()).toEqual([])
    expect(fetchedFlags()).toEqual([])

    await userEvent.click(box())
    await expect.poll(() => rowFlags().length).toBeGreaterThan(0)
    // The list shows about ten rows of 253; a margin for rows half in view.
    expect(rowFlags().length).toBeLessThan(15)
    await expect.poll(() => sorted(fetchedFlags())).toEqual(sorted(rowFlags()))

    await userEvent.keyboard('nigeria')
    await expect.poll(fetchedFlags).toContain('ng')
  })
})

describe('searching', () => {
  it.each([
    ['Ivory Coast', 'Côte d’Ivoire', 'CI'],
    ['Holland', 'Netherlands', 'NL'],
    ['USA', 'United States', 'US'],
    ['Turkey', 'Türkiye', 'TR'],
  ])('finds a nation by its alias, %s', async (typed, name, code) => {
    await focused()
    await userEvent.keyboard(typed)
    await expect.element(options().first()).toHaveAccessibleName(name)
    await userEvent.keyboard('{Enter}')
    await expect.element(value()).toHaveTextContent(code)
    await expect.element(box()).toHaveValue(name)
  })

  it('finds the home nations by name', async () => {
    await focused()
    await userEvent.keyboard('scot')
    await userEvent.keyboard('{Enter}')
    await expect.element(value()).toHaveTextContent('GB-SCT')
  })

  it('has no United Kingdom, since FM has none', async () => {
    await focused()
    await userEvent.keyboard('united kingdom')
    await expect.element(page.getByText('No matches')).toBeVisible()
  })
})

describe('the flags', () => {
  it('lead each option, decorative, so the name alone is the accessible name', async () => {
    await focused()
    await userEvent.keyboard('england')
    const england = page.getByRole('option', { name: 'England', exact: true })
    await expect.element(england).toBeVisible()
    await expect.poll(() => england.element().querySelector('img')?.getAttribute('alt')).toBe('')
    await expect.element(england).toHaveAccessibleName('England')
  })

  it('lead the picked nation while the select is closed', async () => {
    await focused({ value: 'GB-WLS' })
    await expect.element(box()).toHaveValue('Wales')
    await expect
      .poll(() => box().element().parentElement?.querySelector('img')?.getAttribute('src'))
      .toMatch(/gb-wls/)
  })
})
