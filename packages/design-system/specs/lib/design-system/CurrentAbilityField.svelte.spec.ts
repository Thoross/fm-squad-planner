import { userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import CurrentAbilityField from '#lib/design-system/CurrentAbilityField.svelte'
import { fills, inForm, slider, values, youth } from './testing/ratingFields.ts'

describe('current ability', () => {
  it('is a slider followed by a Youth scale checkbox, unchecked by default', async () => {
    await render(CurrentAbilityField, {})
    await expect.element(slider('Current ability')).toHaveAttribute('aria-valuetext', 'not set')
    await expect.element(youth()).not.toBeChecked()
  })

  it('reads its value on the first-team scale until Youth scale is checked', async () => {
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

  it('starts checked for a youth-scaled rating', async () => {
    await inForm({ stars: 2, scale: 'youth' })
    await expect.element(youth()).toBeChecked()
  })

  it('forwards Enter on the checkbox as a submit, without toggling it', async () => {
    const onsubmit = vi.fn()
    await inForm({ stars: 3 }, onsubmit)
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    expect(onsubmit).toHaveBeenCalledOnce()
    await expect.element(youth()).not.toBeChecked()
  })

  it('leaves other keys on the checkbox alone', async () => {
    const onsubmit = vi.fn()
    await inForm({ stars: 3 }, onsubmit)
    await userEvent.tab()
    await userEvent.keyboard('a')
    expect(onsubmit).not.toHaveBeenCalled()
  })
})
