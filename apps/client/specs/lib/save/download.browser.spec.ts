import { afterEach, expect, it, vi } from 'vite-plus/test'
import { downloadFile } from '#lib/save/download.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('hands the browser the file under its name, then lets the contents go', async () => {
  vi.useFakeTimers()
  const create = vi.spyOn(URL, 'createObjectURL')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

  downloadFile({ name: 'Pep — FM26 — 2026-11-18.fmsp.json', contents: '{"a":1}' })

  const clicked = click.mock.contexts[0] as HTMLAnchorElement
  expect(clicked.download).toBe('Pep — FM26 — 2026-11-18.fmsp.json')
  const blob = create.mock.calls[0][0] as Blob
  expect(blob.type).toBe('application/json')
  expect(await blob.text()).toBe('{"a":1}')
  expect(revoke).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revoke).toHaveBeenCalledWith(clicked.href)
})
