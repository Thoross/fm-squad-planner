// A depth-risk finding: a wrapping button named by its severity, its position
// and its sentence.
import { page, userEvent } from 'vitest/browser'
import { describe, expect, it, vi } from 'vitest'
import { render } from 'vitest-browser-svelte'
import '../../../src/styles.css'
import Finding from '#lib/design-system/Finding.svelte'

describe('a finding', () => {
  it.each([
    ['critical', 'Critical', '0'],
    ['warning', 'Warning', '!'],
    ['note', 'Note', 'i'],
  ] as const)('reads a %s finding in words', async (severity, word, symbol) => {
    const onclick = vi.fn()
    render(Finding, {
      severity,
      position: 'DL',
      text: 'No #2: nobody covers Rhys Fenwick.',
      onclick,
    })

    const row = page.getByRole('button', {
      name: `${word} DL No #2: nobody covers Rhys Fenwick.`,
    })
    await expect.element(page.getByRole('img', { name: word })).toHaveTextContent(symbol)
    await userEvent.click(row)
    expect(onclick).toHaveBeenCalledOnce()
  })

  it('wraps its sentence', async () => {
    render(Finding, { severity: 'note', position: 'MC', text: 'A long sentence. '.repeat(20) })

    expect(getComputedStyle(page.getByRole('button').element()).whiteSpace).toBe('normal')
  })
})
