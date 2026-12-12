// The depth chart's drag (ADR 0007 §2): hand-rolled pointer events, a 5px
// threshold, drop targets hit-tested by `[data-drop]`, and the click after a
// drag swallowed. Driven with real pointer events in Chromium.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { flushSync } from 'svelte'
import { Drag } from '#lib/depth-chart/drag.svelte.ts'

let root: HTMLElement
let cleanup: () => void
let drag: Drag
const describeDrop = vi.fn((source: string, target: string | null) => `${source} → ${target}`)
const ondrop = vi.fn()
const onclick = vi.fn()

beforeEach(() => {
  document.body.innerHTML = `
    <div id="root" style="display:grid;gap:20px;width:200px">
      <div id="source" data-drag="a" style="height:40px">
        <button id="button" style="height:10px">x</button>
        <div id="slider" role="slider" style="height:10px"></div>
        <input id="input" style="height:10px" />
      </div>
      <button id="card" data-drag="c" style="height:40px">card</button>
      <div id="target" data-drop="t" style="height:40px"></div>
      <div id="plain" style="height:40px"></div>
    </div>
    <div id="outside" data-drop="o" style="height:40px"></div>`
  root = document.getElementById('root')!
  root.addEventListener('click', onclick)
  drag = new Drag({ describe: describeDrop, ondrop })
  cleanup = drag.attach(root)
  vi.clearAllMocks()
})
afterEach(() => cleanup())

/** The centre of an element, in client coordinates. */
function centre(id: string) {
  const box = document.getElementById(id)!.getBoundingClientRect()
  return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
}

function pointer(type: string, on: EventTarget, at: { x: number; y: number }, extra = {}) {
  on.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: at.x,
      clientY: at.y,
      pointerId: 1,
      isPrimary: true,
      button: 0,
      ...extra,
    }),
  )
  flushSync()
}

/** Press on `from`, move to `to`, release there, then the browser's click. */
function dragTo(from: string, to: { x: number; y: number }) {
  const start = centre(from)
  pointer('pointerdown', document.getElementById(from)!, start)
  pointer('pointermove', window, to)
  pointer('pointerup', window, to)
  document.getElementById(from)!.click()
}

describe('a drag', () => {
  it('drops a source on the target under the pointer, swallowing the click after', () => {
    dragTo('source', centre('target'))
    expect(ondrop).toHaveBeenCalledWith('a', 't')
    expect(onclick).not.toHaveBeenCalled()
    document.getElementById('source')!.click()
    expect(onclick).toHaveBeenCalledOnce()
  })

  it('swallows only the click straight after the drop', async () => {
    dragTo('source', centre('plain'))
    await new Promise((resolve) => setTimeout(resolve))
    document.getElementById('source')!.click()
    expect(onclick).toHaveBeenCalledOnce()
  })

  it('does not start under 5px, so a press is still a click', () => {
    const start = centre('source')
    pointer('pointerdown', document.getElementById('source')!, start)
    pointer('pointermove', window, { x: start.x + 3, y: start.y + 3 })
    expect(drag.dragging).toBe(false)
    pointer('pointerup', window, start)
    document.getElementById('source')!.click()
    expect(ondrop).not.toHaveBeenCalled()
    expect(onclick).toHaveBeenCalledOnce()
  })

  it('starts at 5px, following the pointer with the label of what the drop will do', () => {
    const start = centre('source')
    pointer('pointerdown', document.getElementById('source')!, start)
    pointer('pointermove', window, { x: start.x + 5, y: start.y })
    expect(drag.dragging).toBe(true)
    expect(drag.label).toBe('a → null')
    const over = centre('target')
    pointer('pointermove', window, over)
    expect(drag.label).toBe('a → t')
    expect({ x: drag.x, y: drag.y }).toEqual(over)
    expect(document.getElementById('target')!.hasAttribute('data-drop-over')).toBe(true)
    pointer('pointermove', window, centre('plain'))
    expect(document.getElementById('target')!.hasAttribute('data-drop-over')).toBe(false)
    pointer('pointerup', window, centre('plain'))
    expect(drag.dragging).toBe(false)
    expect(drag.label).toBeNull()
  })

  it('drops nothing off a target or on a target outside the chart', () => {
    dragTo('source', centre('plain'))
    dragTo('source', centre('outside'))
    expect(ondrop).not.toHaveBeenCalled()
  })

  it.each(['button', 'slider', 'input'])('never starts from a %s', (id) => {
    dragTo(id, centre('target'))
    expect(drag.dragging).toBe(false)
    expect(ondrop).not.toHaveBeenCalled()
  })

  it('starts from a source that is itself a button, such as a position card', () => {
    dragTo('card', centre('target'))
    expect(ondrop).toHaveBeenCalledWith('c', 't')
  })

  it('never starts outside a source, or from a secondary button or pointer', () => {
    dragTo('target', centre('plain'))
    const start = centre('source')
    const source = document.getElementById('source')!
    pointer('pointerdown', source, start, { button: 2 })
    pointer('pointermove', window, centre('target'))
    pointer('pointerdown', source, start, { isPrimary: false })
    pointer('pointermove', window, centre('target'))
    expect(drag.dragging).toBe(false)
  })

  it('follows only the pointer that started it', () => {
    pointer('pointerdown', document.getElementById('source')!, centre('source'))
    pointer('pointermove', window, centre('target'), { pointerId: 2 })
    expect(drag.dragging).toBe(false)
    pointer('pointermove', window, centre('target'))
    pointer('pointerup', window, centre('target'), { pointerId: 2 })
    expect(drag.dragging).toBe(true)
    pointer('pointerup', window, centre('target'))
    expect(ondrop).toHaveBeenCalledOnce()
  })

  it('is called off by the browser or by Esc, dropping nothing', () => {
    pointer('pointerdown', document.getElementById('source')!, centre('source'))
    pointer('pointermove', window, centre('target'))
    pointer('pointercancel', window, centre('target'))
    expect(drag.dragging).toBe(false)
    expect(document.getElementById('target')!.hasAttribute('data-drop-over')).toBe(false)

    pointer('pointerdown', document.getElementById('source')!, centre('source'))
    pointer('pointermove', window, centre('target'))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(drag.dragging).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(drag.dragging).toBe(false)
    // Moving on after Esc starts nothing again.
    pointer('pointermove', window, centre('plain'))
    expect(drag.dragging).toBe(false)
    pointer('pointerup', window, centre('target'))
    document.getElementById('source')!.click()
    expect(ondrop).not.toHaveBeenCalled()
    // The click after the called-off drag is swallowed too.
    expect(onclick).not.toHaveBeenCalled()
  })

  it('drags by touch and pen through the same codepath', () => {
    for (const pointerType of ['touch', 'pen']) {
      const start = centre('source')
      pointer('pointerdown', document.getElementById('source')!, start, { pointerType })
      pointer('pointermove', window, centre('target'), { pointerType })
      expect(drag.label).toBe('a → t')
      pointer('pointerup', window, centre('target'), { pointerType })
    }
    expect(ondrop).toHaveBeenCalledTimes(2)
  })

  it('stops listening once detached', () => {
    cleanup()
    dragTo('source', centre('target'))
    expect(ondrop).not.toHaveBeenCalled()
    cleanup = () => {}
  })
})
