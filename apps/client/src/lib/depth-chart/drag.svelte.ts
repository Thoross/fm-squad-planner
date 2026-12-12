// The depth chart's drag (ADR 0007 §2): pointer events, so mouse, pen and
// touch share one codepath. A press on a `[data-drag]` source becomes a drag
// once the pointer has moved 5px; the target is whichever `[data-drop]` is
// under the pointer, inside the element this is attached to; and the click
// that follows a real drag is swallowed. A press on anything that owns its
// own gesture never starts one. What the keys mean is the caller's: this only
// reads them off the elements.

/** How far the pointer moves before a press becomes a drag. */
const THRESHOLD = 5

/** Elements with a gesture of their own, which a drag never starts from. */
const OWN_GESTURE = 'input, button, select, textarea, [role="slider"]'

export interface DragOptions {
  /** What dropping `source` on `target` (or on nothing) would do, as the label says it. */
  describe: (source: string, target: string | null) => string
  /** A drop of `source` on `target`. */
  ondrop: (source: string, target: string) => void
}

/** One drag at a time, its label and position reactive for the page to draw. */
export class Drag {
  /** A drag is under way: past the threshold, not yet dropped. */
  dragging = $state(false)
  /** The floating label's text while dragging. */
  label: string | null = $state(null)
  /** Where the pointer is, in client coordinates. */
  x = $state(0)
  y = $state(0)

  readonly #options: DragOptions

  constructor(options: DragOptions) {
    this.#options = options
  }

  /** Listen for drags inside `root`; the returned function stops. */
  attach = (root: HTMLElement): (() => void) => {
    /** The press under way. `cancelled` after Esc, until its pointer comes up. */
    let press: {
      pointerId: number
      x: number
      y: number
      source: string
      cancelled: boolean
    } | null = null
    let over: HTMLElement | null = null
    let swallow = false

    const targetAt = (x: number, y: number): HTMLElement | null => {
      const hit = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]') ?? null
      return hit !== null && root.contains(hit) ? hit : null
    }

    const hover = (target: HTMLElement | null) => {
      over?.removeAttribute('data-drop-over')
      over = target
      over?.setAttribute('data-drop-over', '')
    }

    /** Stop showing the drag. */
    const settle = () => {
      hover(null)
      this.dragging = false
      this.label = null
    }

    const end = () => {
      press = null
      settle()
    }

    const onpointerdown = (event: PointerEvent) => {
      const at = event.target as Element
      const source = at.closest<HTMLElement>('[data-drag]')
      // A source that is itself a button (a position card) still drags.
      const own = at.closest(OWN_GESTURE)
      if (!event.isPrimary || event.button !== 0 || source === null || (own && own !== source)) {
        return
      }
      press = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        source: source.dataset.drag!,
        cancelled: false,
      }
    }

    const onpointermove = (event: PointerEvent) => {
      if (press === null || event.pointerId !== press.pointerId || press.cancelled) {
        return
      }
      const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y)
      if (!this.dragging && moved < THRESHOLD) {
        return
      }
      this.dragging = true
      this.x = event.clientX
      this.y = event.clientY
      hover(targetAt(event.clientX, event.clientY))
      this.label = this.#options.describe(press.source, over?.dataset.drop ?? null)
    }

    const onpointerup = (event: PointerEvent) => {
      if (press === null || event.pointerId !== press.pointerId) {
        return
      }
      const { source } = press
      // A drag called off with Esc still owes the browser's click.
      const dragged = this.dragging || press.cancelled
      const target = this.dragging ? targetAt(event.clientX, event.clientY) : null
      end()
      if (!dragged) {
        return
      }
      swallow = true
      // A click only follows on the same turn, if at all.
      setTimeout(() => (swallow = false))
      if (target !== null) {
        this.#options.ondrop(source, target.dataset.drop!)
      }
    }

    const onclick = (event: MouseEvent) => {
      if (swallow) {
        swallow = false
        event.preventDefault()
        event.stopPropagation()
      }
    }

    const onkeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.dragging) {
        press!.cancelled = true
        settle()
      }
    }

    root.addEventListener('pointerdown', onpointerdown)
    window.addEventListener('pointermove', onpointermove)
    window.addEventListener('pointerup', onpointerup)
    window.addEventListener('pointercancel', end)
    window.addEventListener('click', onclick, true)
    window.addEventListener('keydown', onkeydown)
    return () => {
      end()
      root.removeEventListener('pointerdown', onpointerdown)
      window.removeEventListener('pointermove', onpointermove)
      window.removeEventListener('pointerup', onpointerup)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('click', onclick, true)
      window.removeEventListener('keydown', onkeydown)
    }
  }
}
