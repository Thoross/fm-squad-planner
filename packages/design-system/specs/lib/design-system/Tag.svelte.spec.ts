// A registration tag: short text whose meaning is its name and tooltip, and
// dashed when it is unknown.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Tag from '#lib/design-system/Tag.svelte'

describe('a tag', () => {
  it('is named by its meaning', async () => {
    await render(Tag, { text: 'U21·Yth', meaning: 'Exempt: under 21, youth contract' })

    const tag = page.getByRole('img', { name: 'Exempt: under 21, youth contract' })
    await expect.element(tag).toHaveTextContent('U21·Yth')
    await expect.element(tag).toHaveAttribute('title', 'Exempt: under 21, youth contract')
    expect(getComputedStyle(tag.element()).borderStyle).toBe('solid')
  })

  it.each(['F?', 'age?'])('is dashed when %s is unknown', async (text) => {
    await render(Tag, { text, meaning: 'Unknown' })

    const tag = page.getByRole('img', { name: 'Unknown' }).element()
    expect(getComputedStyle(tag).borderStyle).toBe('dashed')
    expect(tag.hasAttribute('data-unknown')).toBe(true)
  })
})
