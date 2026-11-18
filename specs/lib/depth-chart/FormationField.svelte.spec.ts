// The formation field view (spec story 70), in real Chromium.
import { page } from 'vitest/browser'
import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import '#lib/design-system/tokens.css'
import FormationField from '#lib/depth-chart/FormationField.svelte'
import { chartSave, slotted } from './testing/chart-save'

const squad = chartSave([['Bukayo Saka', ['AMR']]])
const save = slotted(squad.save, squad.at('AMR').id, [squad.idOf('Bukayo Saka')])

describe('the formation field view', () => {
  it('draws each position in its group’s shape and its band’s colour, first choice under it', async () => {
    await render(FormationField, { save, formationId: squad.formationId })
    const field = page.getByTestId('formation-field')
    await expect.element(field).toHaveAttribute('aria-hidden', 'true')
    const spot = (code: string) =>
      [...document.querySelectorAll<HTMLElement>('[data-band]')].find((el) =>
        el.textContent?.includes(code),
      )!
    const amr = spot('AMR')
    expect(amr.dataset).toMatchObject({ band: 'attack', shape: 'diamond' })
    expect(amr.textContent).toContain('Bukayo Saka')
    const svg = amr.querySelector('svg')!
    expect(svg.style.color).toBe('var(--band-attack)')
    // The token resolves, so the shape is drawn in colour, not the default black.
    expect(getComputedStyle(svg).color).not.toBe('rgb(0, 0, 0)')
    expect(spot('GK').dataset).toMatchObject({ band: 'keeper', shape: 'square' })
    expect(spot('ST').dataset).toMatchObject({ band: 'attack', shape: 'triangle' })
    expect(spot('ST').textContent).toContain('—')
    expect(document.querySelectorAll('[data-band]')).toHaveLength(11)
  })
})
