import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { downloadFile } from '#lib/save/download.ts'
import ReplaceSaveDialog from '#lib/save/ReplaceSaveDialog.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'

vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))

afterEach(() => vi.mocked(downloadFile).mockClear())

const dialog = () => page.getByRole('alertdialog')

async function open(onconfirm: () => Promise<string | null> = () => Promise.resolve(null)) {
  const save = loaded()
  const { rerender } = await render(ReplaceSaveDialog, {
    save,
    open: true,
    action: 'Import and replace',
    onconfirm,
  })
  return { save, rerender }
}

describe('the replace confirm', () => {
  it('names what will be lost, and that an account keeps both', async () => {
    await open()

    await expect.element(dialog()).toBeVisible()
    await expect.element(page.getByRole('heading', { name: 'Replace your save?' })).toBeVisible()
    const text = dialog().element().textContent
    expect(text).toContain(
      'This browser keeps one save, so going on deletes Test Manager’s save at Test United, with 2 players and no formations. This can’t be undone.',
    )
    expect(text).toContain('With an account, you can keep both saves.')
  })

  it('opens on Cancel, which keeps the save', async () => {
    const onconfirm = vi.fn(() => Promise.resolve(null))
    await open(onconfirm)

    await expect.element(page.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    await page.getByRole('button', { name: 'Cancel' }).click()

    await expect.element(dialog()).not.toBeInTheDocument()
    expect(onconfirm).not.toHaveBeenCalled()
  })

  it('exports the save first, and stays open', async () => {
    const { save } = await open()

    await page.getByRole('button', { name: 'Export it first' }).click()

    expect(downloadFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: expect.stringMatching(/^Test Manager — FM26 — /) }),
    )
    expect(save.current).not.toBeNull()
    await expect.element(dialog()).toBeVisible()
  })

  it('names the file it sent, and offers to export again', async () => {
    await open()
    await expect.element(page.getByRole('status')).toBeEmptyDOMElement()

    await page.getByRole('button', { name: 'Export it first' }).click()

    const { name } = vi.mocked(downloadFile).mock.calls[0]![0]
    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent(
        `Sent ${name} to your browser. Check it’s in your downloads before you go on.`,
      )
    await expect
      .element(page.getByRole('button', { name: 'Export it first' }))
      .not.toBeInTheDocument()
    await expect.element(page.getByRole('button', { name: 'Import and replace' })).toBeEnabled()

    await page.getByRole('button', { name: 'Export again' }).click()
    expect(downloadFile).toHaveBeenCalledTimes(2)
  })

  it.each(['Cancel', 'Import and replace'])(
    'starts again when reopened after %s',
    async (close) => {
      const { rerender } = await open()
      await page.getByRole('button', { name: 'Export it first' }).click()
      await expect.element(page.getByRole('button', { name: 'Export again' })).toBeVisible()

      await page.getByRole('button', { name: close }).click()
      await expect.element(dialog()).not.toBeInTheDocument()
      await rerender({ open: false })
      await rerender({ open: true })

      await expect.element(page.getByRole('button', { name: 'Export it first' })).toBeVisible()
      await expect.element(page.getByRole('status')).toBeEmptyDOMElement()
    },
  )

  it('replaces on confirm, then closes', async () => {
    const onconfirm = vi.fn(() => Promise.resolve(null))
    await open(onconfirm)

    await page.getByRole('button', { name: 'Import and replace' }).click()

    expect(onconfirm).toHaveBeenCalledOnce()
    await expect.element(dialog()).not.toBeInTheDocument()
  })

  it('stays open and says why when the replace was refused', async () => {
    await open(() => Promise.resolve('Try again.'))

    await page.getByRole('button', { name: 'Import and replace' }).click()

    await expect.element(page.getByRole('alert')).toHaveTextContent('Try again.')
    await expect.element(dialog()).toBeVisible()
  })

  it('can’t be confirmed twice while it replaces', async () => {
    let finish!: (refusal: string | null) => void
    await open(() => new Promise((resolve) => (finish = resolve)))

    await page.getByRole('button', { name: 'Import and replace' }).click()

    await expect.element(page.getByRole('button', { name: 'Import and replace' })).toBeDisabled()
    finish(null)
    await expect.element(dialog()).not.toBeInTheDocument()
  })
})
