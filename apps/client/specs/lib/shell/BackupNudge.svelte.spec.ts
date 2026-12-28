import { page } from 'vite-plus/test/browser'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { render } from 'vitest-browser-svelte'
import { downloadFile } from '#lib/save/download.ts'
import BackupNudge from '#lib/shell/BackupNudge.svelte'
import { loaded } from '#specs/fixtures/loaded.ts'
import '../../../src/routes/layout.css'

vi.mock('#lib/save/download.ts', () => ({ downloadFile: vi.fn() }))

afterEach(() => vi.mocked(downloadFile).mockClear())

const nudge = () => page.getByRole('alert', { name: 'Backup' })

describe('the backup nudge', () => {
  it('shows nothing while the browser keeps the save', async () => {
    await render(BackupNudge, { save: loaded() })

    expect(nudge().query()).toBeNull()
  })

  it('goes once the save is in the account', async () => {
    const save = loaded()
    save.backupNudge = true
    await render(BackupNudge, { save })
    await expect.element(nudge()).toBeVisible()

    save.mode = 'account'

    await expect.element(nudge()).not.toBeInTheDocument()
  })

  it('exports a backup, then goes', async () => {
    const save = loaded()
    save.backupNudge = true
    await render(BackupNudge, { save })

    await expect.element(nudge()).toBeVisible()
    expect(nudge().element().textContent).toContain(
      'This browser may clear your save to free up space. Export a backup to keep a copy.',
    )
    await page.getByRole('button', { name: 'Export a backup' }).click()

    expect(downloadFile).toHaveBeenCalledWith(
      expect.objectContaining({ name: expect.stringMatching(/\.fmsp\.json$/) }),
    )
    await expect.element(nudge()).not.toBeInTheDocument()
  })

  it('keeps its buttons off its text on a phone', async () => {
    await page.viewport(390, 844)
    const save = loaded()
    save.backupNudge = true
    await render(BackupNudge, { save })

    const right = (element: Element) => element.getBoundingClientRect().right
    const left = (name: string) =>
      page.getByRole('button', { name }).element().getBoundingClientRect().left
    const text = right(page.getByText(/^This browser may clear/).element())
    expect(text).toBeLessThanOrEqual(Math.min(left('Export a backup'), left('Dismiss')))
  })

  it('goes when dismissed, exporting nothing', async () => {
    const save = loaded()
    save.backupNudge = true
    await render(BackupNudge, { save })

    await page.getByRole('button', { name: 'Dismiss' }).click()

    await expect.element(nudge()).not.toBeInTheDocument()
    expect(downloadFile).not.toHaveBeenCalled()
  })
})
