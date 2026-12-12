import { page, userEvent } from 'vite-plus/test/browser'
import { describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import PotentialField from '#lib/design-system/PotentialField.svelte'
import {
  button,
  fills,
  inForm,
  slider,
  values,
  youth,
  type Initial,
} from './testing/ratingFields.ts'

describe('the Tab run', () => {
  it('is current ability, Youth scale, Potential, + Add a ceiling', async () => {
    await inForm({ stars: 3, floor: 3, ceiling: 3 })
    await expect.element(slider('Current ability')).toHaveFocus()
    await userEvent.tab()
    await expect.element(youth()).toHaveFocus()
    await userEvent.tab()
    await expect.element(slider('Potential')).toHaveFocus()
    await userEvent.tab()
    await expect.element(button('+ Add a ceiling')).toHaveFocus()
    await userEvent.tab()
    await expect.element(button('After')).toHaveFocus()
  })

  it('with a range, is floor, ceiling and ×', async () => {
    await inForm({ floor: 2, ceiling: 4.5 })
    await userEvent.tab()
    await userEvent.tab()
    await expect.element(slider('Potential floor')).toHaveFocus()
    await userEvent.tab()
    await expect.element(slider('Potential ceiling')).toHaveFocus()
    await userEvent.tab()
    await expect.element(button('Remove the ceiling')).toHaveFocus()
  })
})

describe('a fixed potential', () => {
  /** Focus the Potential slider: past current ability and Youth scale. */
  async function onPotential(initial: Initial = {}, onsubmit?: () => void) {
    await inForm(initial, onsubmit)
    await userEvent.tab()
    await userEvent.tab()
    await expect.element(page.getByRole('slider').nth(1)).toHaveFocus()
  }

  it('is one Potential slider, not set, with no ceiling to add yet', async () => {
    await render(PotentialField, {})
    await expect.element(slider('Potential')).toHaveAttribute('aria-valuetext', 'not set')
    expect(page.getByRole('slider').all()).toHaveLength(1)
    expect(button('+ Add a ceiling').query()).toBeNull()
  })

  it('reads a floor with no ceiling yet as fixed', async () => {
    await render(PotentialField, { floor: 3 })
    await expect.element(slider('Potential')).toHaveAttribute('aria-valuetext', '3')
  })

  it('stays empty on a step down from empty', async () => {
    await onPotential()
    await userEvent.keyboard('{ArrowLeft}')
    expect(values()).toMatchObject({ floor: null, ceiling: null })
  })

  it('sets the floor and the ceiling together', async () => {
    await onPotential()
    await userEvent.keyboard('3')
    await expect.element(slider('Potential')).toHaveAttribute('aria-valuetext', '3')
    expect(values()).toMatchObject({ floor: 3, ceiling: 3 })

    await userEvent.keyboard('{ArrowLeft}')
    expect(values()).toMatchObject({ floor: 2.5, ceiling: 2.5 })
  })

  it('offers no ceiling at 5 stars', async () => {
    await onPotential({ floor: 4.5, ceiling: 4.5 })
    await expect.element(button('+ Add a ceiling')).toBeVisible()
    await userEvent.keyboard('{End}')
    expect(button('+ Add a ceiling').query()).toBeNull()
  })

  it('+ Add a ceiling opens the ceiling half a star above the floor and focuses it', async () => {
    await onPotential({ floor: 3, ceiling: 3 })
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')

    await expect.element(slider('Potential ceiling')).toHaveFocus()
    await expect.element(slider('Potential floor')).toBeVisible()
    await expect.element(slider('Potential ceiling')).toHaveAttribute('aria-valuetext', '3.5')
    expect(values()).toMatchObject({ floor: 3, ceiling: 3.5 })
  })

  it('forwards Enter on the slider as a submit', async () => {
    const onsubmit = vi.fn()
    await onPotential({ floor: 3, ceiling: 3 }, onsubmit)
    await userEvent.keyboard('{Enter}')
    expect(onsubmit).toHaveBeenCalledOnce()
  })
})

describe('a potential range', () => {
  /** Tab from the button before to the named control. */
  async function tabTo(initial: Initial, name: 'Potential floor' | 'Potential ceiling') {
    await inForm(initial)
    await userEvent.tab()
    await userEvent.tab()
    if (name === 'Potential ceiling') {
      await userEvent.tab()
    }
    await expect.element(slider(name)).toHaveFocus()
  }

  it('draws gold to the floor and grey headroom to the ceiling on both sliders', async () => {
    await inForm({ floor: 2, ceiling: 4.5 })
    const drawn = [...Array(4).fill('gold'), ...Array(5).fill('grey'), 'empty']
    expect(fills('Potential floor')).toEqual(drawn)
    expect(fills('Potential ceiling')).toEqual(drawn)
  })

  it('reads only its own end on each slider', async () => {
    await inForm({ floor: 2, ceiling: 4.5 })
    await expect.element(slider('Potential floor')).toHaveAttribute('aria-valuetext', '2')
    await expect.element(slider('Potential ceiling')).toHaveAttribute('aria-valuetext', '4.5')
  })

  it('keeps the ceiling put when the floor moves under it', async () => {
    await tabTo({ floor: 2, ceiling: 4.5 }, 'Potential floor')
    await userEvent.keyboard('3')
    expect(values()).toMatchObject({ floor: 3, ceiling: 4.5 })
    await userEvent.keyboard('1')
    expect(values()).toMatchObject({ floor: 1, ceiling: 4.5 })
  })

  it('pushes the ceiling up when the floor passes it, and keeps the range showing', async () => {
    await tabTo({ floor: 2, ceiling: 3 }, 'Potential floor')
    await userEvent.keyboard('4')
    expect(values()).toMatchObject({ floor: 4, ceiling: 4 })
    await expect.element(slider('Potential floor')).toHaveFocus()
    await expect.element(slider('Potential ceiling')).toBeVisible()

    // Now level with the floor, the ceiling moves with it again.
    await userEvent.keyboard('{ArrowLeft}')
    expect(values()).toMatchObject({ floor: 3.5, ceiling: 3.5 })
  })

  it('collapses to a fixed potential once focus leaves a range level with its floor', async () => {
    await tabTo({ floor: 2, ceiling: 3 }, 'Potential ceiling')
    await userEvent.keyboard('{Home}')
    await expect.element(slider('Potential ceiling')).toHaveFocus()

    await userEvent.tab({ shift: true })
    await expect.element(slider('Potential floor')).toHaveFocus()

    await userEvent.tab({ shift: true })
    expect(slider('Potential ceiling').query()).toBeNull()
    await expect.element(slider('Potential')).toHaveAttribute('aria-valuetext', '2')
  })

  it('keeps a range that differs from its floor once focus leaves', async () => {
    await tabTo({ floor: 2, ceiling: 3 }, 'Potential floor')
    await userEvent.tab({ shift: true })
    await expect.element(slider('Potential ceiling')).toBeVisible()
  })

  it('never takes the ceiling below the floor', async () => {
    await tabTo({ floor: 2, ceiling: 4.5 }, 'Potential ceiling')
    await expect.element(slider('Potential ceiling')).toHaveAttribute('aria-valuemin', '2')
    await userEvent.keyboard('{Home}{ArrowLeft}1')
    expect(values()).toMatchObject({ floor: 2, ceiling: 2 })
    await expect.element(slider('Potential ceiling')).toHaveFocus()
  })

  it('× makes the potential fixed at the floor and focuses + Add a ceiling', async () => {
    await tabTo({ floor: 2, ceiling: 4.5 }, 'Potential ceiling')
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')

    expect(values()).toMatchObject({ floor: 2, ceiling: 2 })
    expect(slider('Potential ceiling').query()).toBeNull()
    await expect.element(slider('Potential')).toHaveAttribute('aria-valuetext', '2')
    await expect.element(button('+ Add a ceiling')).toHaveFocus()
  })

  it('× at a 5-star floor focuses the Potential slider, as there is no ceiling to add', async () => {
    await tabTo({ floor: 4.5, ceiling: 5 }, 'Potential floor')
    await userEvent.keyboard('{End}')
    await userEvent.click(button('Remove the ceiling'))

    expect(values()).toMatchObject({ floor: 5, ceiling: 5 })
    await expect.element(slider('Potential')).toHaveFocus()
  })
})
