import { describe, it, expect, vi } from 'vite-plus/test'
import { onScripted } from '../testing/activeSaveFixtures'

describe('watch', () => {
  function fakeWindow(visibilityState: DocumentVisibilityState) {
    const doc = Object.assign(new EventTarget(), { visibilityState })
    return Object.assign(new EventTarget(), { document: doc }) as unknown as Window
  }

  it('checks on focus and on visibility while visible, until cleaned up', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()
    const win = fakeWindow('visible')

    const stop = save.watch(win)
    win.dispatchEvent(new Event('focus'))
    win.document.dispatchEvent(new Event('visibilitychange'))
    expect(check).toHaveBeenCalledTimes(2)

    stop()
    win.dispatchEvent(new Event('focus'))
    win.document.dispatchEvent(new Event('visibilitychange'))
    expect(check).toHaveBeenCalledTimes(2)
  })

  it('does not check while hidden', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()
    const win = fakeWindow('hidden')

    save.watch(win)
    win.document.dispatchEvent(new Event('visibilitychange'))

    expect(check).not.toHaveBeenCalled()
  })

  it('watches the real window by default', async () => {
    const { save } = await onScripted()
    const check = vi.spyOn(save, 'checkCurrent').mockResolvedValue()

    const stop = save.watch()
    window.dispatchEvent(new Event('focus'))
    stop()

    expect(check).toHaveBeenCalledTimes(1)
  })
})
