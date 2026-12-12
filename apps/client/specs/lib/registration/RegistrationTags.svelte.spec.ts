import { page } from 'vite-plus/test/browser'
import { expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import RegistrationTags from '#lib/registration/RegistrationTags.svelte'
import type { Tag } from '#lib/registration/tags.ts'

const tags: Tag[] = [
  { kind: 'foreign_unknown', text: 'F?', meaning: 'Registered, and foreign status is unknown' },
  { kind: 'age_unknown', text: 'age?', meaning: 'Counted because the age is unknown' },
]

it('shows each tag’s short text, named and titled by its meaning', async () => {
  await render(RegistrationTags, { tags })

  const foreign = page.getByRole('img', { name: 'Registered, and foreign status is unknown' })
  await expect.element(foreign).toHaveTextContent('F?')
  await expect
    .element(foreign)
    .toHaveAttribute('title', 'Registered, and foreign status is unknown')
  const age = page.getByRole('img', { name: 'Counted because the age is unknown' })
  await expect.element(age).toHaveTextContent('age?')
  await expect.element(age).toHaveAttribute('title', 'Counted because the age is unknown')
})

it('renders nothing for a player with no tags', async () => {
  await render(RegistrationTags, { tags: [] })

  expect(page.getByRole('img').query()).toBeNull()
})
