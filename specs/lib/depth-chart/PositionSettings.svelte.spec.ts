// A position's roles and depth (spec story 69), in real Chromium.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/routes/layout.css'
import PositionSettings from '#lib/depth-chart/PositionSettings.svelte'
import { chartSave } from './testing/chart-save'

const { at } = chartSave([])

function renderSettings(position = at('AMR')) {
  const props = { position, onrole: vi.fn(), ondepth: vi.fn() }
  render(PositionSettings, props)
  return props
}

const options = () =>
  [...document.querySelectorAll('#in-possession-role-listbox [role="option"]')].map((o) =>
    o.textContent?.trim(),
  )

describe('a position’s settings', () => {
  it('offer the group’s in-possession roles alone, keyed <group>::<name>', async () => {
    const props = renderSettings()
    await userEvent.click(page.getByRole('combobox', { name: 'In-possession role' }))
    expect(options()).toEqual([
      'Inside Forward',
      'Inside Winger',
      'Playmaking Winger',
      'Wide Forward',
      'Winger',
    ])
    await userEvent.keyboard('{Enter}')
    expect(props.onrole).toHaveBeenLastCalledWith('in_possession_role', 'Winger::Inside Forward')
  })

  it('offer the group’s out-of-possession roles, show a set role and clear it', async () => {
    const props = renderSettings({ ...at('AMR'), out_of_possession_role: 'Tracking Winger' })
    await expect
      .element(page.getByRole('combobox', { name: 'Out-of-possession role' }))
      .toHaveValue('Tracking Winger')
    await userEvent.click(page.getByRole('button', { name: /clear/i }))
    expect(props.onrole).toHaveBeenLastCalledWith('out_of_possession_role', null)
  })

  it('change the depth one slot at a time, from 1 to 10', async () => {
    const props = renderSettings()
    expect(document.querySelector('output')?.textContent).toBe('2')
    await userEvent.click(page.getByRole('button', { name: 'More slots' }))
    expect(props.ondepth).toHaveBeenLastCalledWith(3)
    await userEvent.click(page.getByRole('button', { name: 'Fewer slots' }))
    expect(props.ondepth).toHaveBeenLastCalledWith(1)
  })

  it('stop at the bounds', async () => {
    renderSettings({ ...at('AMR'), depth: 1 })
    await expect.element(page.getByRole('button', { name: 'Fewer slots' })).toBeDisabled()
  })

  it('stop at ten', async () => {
    renderSettings({ ...at('AMR'), depth: 10 })
    await expect.element(page.getByRole('button', { name: 'More slots' })).toBeDisabled()
  })
})
