// The depth badge: the cover with no finding, else the worst severity's
// symbol, with the app's words as its name so colour never carries it alone.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import DepthBadge from '#lib/design-system/DepthBadge.svelte'

describe('a depth badge', () => {
  it.each([
    ['none', '2'],
    ['critical', '0'],
    ['warning', '!'],
    ['note', 'i'],
  ] as const)('shows %s as %s', async (severity, shown) => {
    await render(DepthBadge, { severity, cover: 2, label: 'Every finding here' })

    const badge = page.getByRole('img', { name: 'Every finding here' })
    await expect.element(badge).toHaveTextContent(shown)
    await expect.element(badge).toHaveAttribute('title', 'Every finding here')
    await expect.element(badge).toHaveAttribute('data-severity', severity)
  })

  it('shows no cover by default', async () => {
    await render(DepthBadge, { label: 'Nobody' })

    await expect.element(page.getByRole('img', { name: 'Nobody' })).toHaveTextContent('0')
  })

  it('is a round pill 22px high', async () => {
    await render(DepthBadge, { cover: 3, label: '3 deep, no issues' })

    const badge = page.getByRole('img').element() as HTMLElement
    expect(getComputedStyle(badge).height).toBe('22px')
    expect(parseFloat(getComputedStyle(badge).borderTopLeftRadius)).toBeGreaterThan(11)
  })
})
