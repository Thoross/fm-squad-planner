// A position card: a button that reads the position, its badge, the first
// choice and their ratings, pressed while selected and dashed while empty.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import PositionCard from '#lib/design-system/PositionCard.svelte'

const player = {
  name: 'Rhys Fenwick',
  nation: 'GB-WLS',
  tags: [
    { text: 'U21·Yth', meaning: 'Exempt: under 21, youth contract' },
    { text: 'age?', meaning: 'Counted because the age is unknown' },
    { text: 'F?', meaning: 'Registered, and foreign status is unknown' },
  ],
  currentAbility: { kind: 'current_ability', stars: 3, scale: 'youth' },
  potential: { kind: 'potential_ability', floor: 3, ceiling: 4.5 },
} as const

const card = () => page.getByRole('button')

describe('a position card', () => {
  it('reads the position, the badge, the first choice and their ratings', async () => {
    render(PositionCard, {
      code: 'DL',
      band: 'defence',
      severity: 'warning',
      badgeLabel: '1 warning: nobody covers Rhys Fenwick',
      player,
    })

    const name = card().element().textContent!.replace(/\s+/g, ' ')
    await expect.element(card()).toHaveAttribute('aria-pressed', 'false')
    expect(name).toContain('DL')
    expect(name).toContain('Rhys Fenwick')
    expect(name).toContain('Current ability 3 of 5 stars, youth scale')
    expect(name).toContain('Potential 3 to 4.5 of 5 stars')
    await expect
      .element(page.getByRole('img', { name: '1 warning: nobody covers Rhys Fenwick' }))
      .toHaveTextContent('!')
    await expect.element(page.getByRole('img', { name: 'Wales' })).toBeInTheDocument()
  })

  it('shows two tags at most', async () => {
    render(PositionCard, { code: 'DL', band: 'defence', badgeLabel: '1 deep', player })

    expect(document.querySelectorAll('[data-slot="tag"]')).toHaveLength(2)
  })

  it('leaves out the flag and tags a player has none of', async () => {
    render(PositionCard, {
      code: 'GK',
      band: 'keeper',
      badgeLabel: '1 deep',
      player: { ...player, nation: undefined, tags: undefined },
    })

    expect(document.querySelector('[data-slot="flag"]')).toBeNull()
    expect(document.querySelector('[data-slot="tag"]')).toBeNull()
  })

  it('says nobody is assigned, dashed, with a critical edge', async () => {
    render(PositionCard, {
      code: 'GK',
      band: 'keeper',
      severity: 'critical',
      badgeLabel: 'Critical: nobody available at GK',
    })

    expect(card().element().textContent).toContain('Nobody assigned')
    const style = getComputedStyle(card().element())
    expect(style.borderStyle).toBe('dashed')
    const probe = document.createElement('i')
    probe.style.color = 'var(--error)'
    document.body.append(probe)
    expect(style.borderTopColor).toBe(getComputedStyle(probe).color)
    probe.remove()
  })

  it('is pressed while selected, and passes events through', async () => {
    const onclick = vi.fn()
    render(PositionCard, {
      code: 'ST',
      band: 'attack',
      badgeLabel: '1 deep',
      selected: true,
      onclick,
    })

    await expect.element(card()).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(card())
    expect(onclick).toHaveBeenCalledOnce()
  })
})
