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

// A tone colours a tag by what it means (the Figma Registration Tag): every
// tag keeps its text, so the colour only adds to it.
describe('a toned tag', () => {
  it.each([
    ['error', '--pill-error-bg', '--error', '--pill-error-text'],
    ['info', '--pill-info-bg', '--pill-info-edge', '--text'],
    ['attention', '--pill-info-bg', '--pill-attention-edge', '--text'],
    ['success', '--pill-success-bg', '--pill-success-edge', '--pill-success-text'],
  ] as const)('fills a %s tag from its pill tokens', async (tone, fill, edge, text) => {
    await render(Tag, { text: 'Injured', meaning: 'Injured', tone })

    const tag = page.getByRole('img', { name: 'Injured' }).element()
    const style = getComputedStyle(tag)
    expect(style.backgroundColor).toBe(colourOf(fill))
    expect(style.borderTopColor).toBe(colourOf(edge))
    expect(style.color).toBe(colourOf(text))
  })

  it('stays dashed and unfilled when unknown, whatever its tone', async () => {
    await render(Tag, { text: 'F?', meaning: 'Unknown', tone: 'attention' })

    const style = getComputedStyle(page.getByRole('img', { name: 'Unknown' }).element())
    expect(style.borderStyle).toBe('dashed')
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)')
    expect(style.color).toBe(colourOf('--pill-neutral-text'))
  })
})

/** A token's computed colour, as `getComputedStyle` writes it. */
function colourOf(token: string): string {
  const probe = document.createElement('span')
  probe.style.color = `var(${token})`
  document.body.append(probe)
  const colour = getComputedStyle(probe).color
  probe.remove()
  return colour
}
