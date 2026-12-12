// Both rating fields in a form, and the queries their specs share.
import { page, userEvent } from 'vite-plus/test/browser'
import type { ComponentProps } from 'svelte'
import { render } from 'vitest-browser-svelte'
import { FILL } from '#lib/design-system/StarRow.svelte'
import RatingsInForm from './RatingsInForm.svelte'

export type Initial = ComponentProps<typeof RatingsInForm>['initial']

export const slider = (name: string) => page.getByRole('slider', { name, exact: true })
export const button = (name: string) => page.getByRole('button', { name, exact: true })
export const youth = () => page.getByRole('checkbox', { name: 'Youth scale' })
export const values = () => JSON.parse(page.getByTestId('values').element().textContent ?? '')

/** Render both fields and Tab from the button before them to the first. */
export async function inForm(initial: Initial = {}, onsubmit?: () => void) {
  await render(RatingsInForm, { initial, onsubmit })
  await userEvent.click(button('Before'))
  await userEvent.tab()
}

/** The fill of each half star a slider draws, as gold, grey or empty. */
export function fills(name: string): string[] {
  const element = slider(name).element()
  return [...element.querySelectorAll('path')].map((path) => {
    const fill = path.getAttribute('fill')
    return fill === FILL.gold ? 'gold' : fill === FILL.headroom ? 'grey' : 'empty'
  })
}
