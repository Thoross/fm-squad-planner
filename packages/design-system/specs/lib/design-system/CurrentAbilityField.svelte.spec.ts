import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import CurrentAbilityField from '#lib/design-system/CurrentAbilityField.svelte'
import { fills, inForm, slider, values, youth } from './testing/ratingFields.ts'

describe('current ability', () => {
  it('is a slider followed by a Youth scale switch, off by default', async () => {
    await render(CurrentAbilityField, {})
    await expect.element(slider('Current ability')).toHaveAttribute('aria-valuetext', 'not set')
    await expect.element(youth()).not.toBeChecked()
  })

  it('reads its value on the first-team scale until Youth scale is on', async () => {
    await inForm({ stars: 3 })
    await expect.element(slider('Current ability')).toHaveAttribute('aria-valuetext', '3 FT')
    expect(fills('Current ability')).toEqual([...Array(6).fill('gold'), ...Array(4).fill('empty')])

    await userEvent.tab()
    await expect.element(youth()).toHaveFocus()
    await userEvent.keyboard(' ')

    await expect.element(youth()).toBeChecked()
    await expect.element(slider('Current ability')).toHaveAttribute('aria-valuetext', '3 Y')
    expect(fills('Current ability')).toEqual([...Array(6).fill('grey'), ...Array(4).fill('empty')])
    expect(values()).toMatchObject({ stars: 3, scale: 'youth' })

    await userEvent.keyboard(' ')
    expect(values()).toMatchObject({ scale: 'first_team' })
  })

  it('sets the stars from the slider', async () => {
    await inForm()
    await userEvent.keyboard('4')
    expect(values()).toMatchObject({ stars: 4, scale: 'first_team' })
  })

  it('starts on for a youth-scaled rating', async () => {
    await inForm({ stars: 2, scale: 'youth' })
    await expect.element(youth()).toBeChecked()
  })

  it('forwards Enter on the switch as a submit, without toggling it', async () => {
    const onsubmit = vi.fn()
    await inForm({ stars: 3 }, onsubmit)
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onsubmit).toHaveBeenCalledOnce()
    await expect.element(youth()).not.toBeChecked()
  })

  it('leaves other keys on the switch alone', async () => {
    const onsubmit = vi.fn()
    await inForm({ stars: 3 }, onsubmit)
    await userEvent.tab()
    await userEvent.keyboard('a')
    expect(onsubmit).not.toHaveBeenCalled()
  })

  it('teaches the half-star keys under the switch, only while the slider has focus', async () => {
    await inForm({ stars: 3 })
    // Potential's slider, also in the form, keeps its own hint.
    const follows = (a: Element, b: Element) =>
      a.compareDocumentPosition(b) === Node.DOCUMENT_POSITION_FOLLOWING
    const ours = page
      .getByText('← → half a star · 3 then 5 = 3.5')
      .elements()
      .filter((hint) => !follows(slider('Potential').element(), hint))
    expect(ours).toHaveLength(1)
    const [hint] = ours
    expect(follows(youth().element(), hint!)).toBe(true)
    await expect.element(slider('Current ability')).toHaveFocus()
    await expect.element(hint!).toBeVisible()

    await userEvent.tab()
    await expect.element(youth()).toHaveFocus()
    await expect.element(hint!).not.toBeVisible()
  })
})
