// A slot chip: the code as text, in its band's colour.
import { page } from 'vite-plus/test/browser'
import { describe, expect, it } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import SlotChip from '#lib/design-system/SlotChip.svelte'
import { tokenIn } from './testing/colour.ts'

describe('a slot chip', () => {
  it.each(['keeper', 'defence', 'midfield', 'attack'] as const)(
    'draws a %s code in its band colour',
    async (band) => {
      await render(SlotChip, { code: 'MCR', band })

      const chip = page.getByText('MCR').element()
      const probe = document.createElement('i')
      probe.style.color = tokenIn('light', `--band-${band}`)
      document.body.append(probe)
      expect(getComputedStyle(chip).color).toBe(getComputedStyle(probe).color)
      expect(getComputedStyle(chip).borderTopColor).toBe(getComputedStyle(probe).color)
      probe.remove()
    },
  )
})
