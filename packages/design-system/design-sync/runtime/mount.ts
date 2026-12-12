// The mirror's mount runtime. A page written as plain HTML marks where a
// component goes, and this mounts the real Svelte component there:
//
//   <div data-fm="Button" data-props='{"variant":"outline"}'>Cancel</div>
//
// `data-fm` names a component in the registry; `data-props` is JSON; the
// element's children become the component's children. Placeholders nest, so
// compound components are written as they are in Svelte:
//
//   <div data-fm="Card"><div data-fm="CardHeader">…</div></div>
//
// Placeholders present when the bundle loads, and any added later, mount on
// their own. `mount(name, target, props)` does it by hand.

import { mount as svelteMount, unmount, type Component } from 'svelte'
import Host from './Host.svelte'

type AnyComponent = Component<Record<string, unknown>>

const registry = new Map<string, AnyComponent>()

export function register(components: Record<string, unknown>): void {
  for (const [name, component] of Object.entries(components)) {
    registry.set(name, component as AnyComponent)
  }
}

export function names(): string[] {
  return [...registry.keys()].sort()
}

function resolve(name: string): AnyComponent {
  const component = registry.get(name)
  if (!component) throw new Error(`FMSP: no component named ${name}. Known: ${names().join(', ')}`)
  return component
}

function propsOf(el: Element): Record<string, unknown> {
  const raw = el.getAttribute('data-props')
  if (!raw) return {}
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    throw new Error(`FMSP: data-props on ${el.getAttribute('data-fm')} is not JSON: ${raw}`)
  }
}

/** Mounts one placeholder. Its children are moved into the component. */
function mountPlaceholder(el: HTMLElement, context?: Map<unknown, unknown>): () => void {
  el.setAttribute('data-fm-mounted', '')
  el.style.display = 'contents'
  const component = resolve(el.getAttribute('data-fm')!)
  const nodes = [...el.childNodes].filter(
    (node) => !(node.nodeType === Node.TEXT_NODE && !node.textContent?.trim()),
  )
  el.replaceChildren()
  const instance = svelteMount(Host, {
    target: el,
    props: { component, props: propsOf(el), nodes },
    context,
  })
  return () => unmount(instance)
}

/** The placeholders under `root` that no other unmounted placeholder under it holds. */
function outermost(root: ParentNode): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>('[data-fm]:not([data-fm-mounted])')]
  return all.filter((el) => {
    const holder = el.parentElement?.closest('[data-fm]')
    return !holder || holder.hasAttribute('data-fm-mounted') || !root.contains(holder)
  })
}

/** Mounts every placeholder under `root`, outermost first; children mount as their parent renders. */
export function mountWithin(root: ParentNode, context?: Map<unknown, unknown>): () => void {
  const teardowns = outermost(root).map((el) => mountPlaceholder(el, context))
  return () => teardowns.forEach((teardown) => teardown())
}

/** Mounts a component by name into `target`, with plain props. Returns the teardown. */
export function mount(
  name: string,
  target: Element,
  props: Record<string, unknown> = {},
  children?: string,
): () => void {
  const el = document.createElement('div')
  el.setAttribute('data-fm', name)
  el.setAttribute('data-props', JSON.stringify(props))
  if (children) el.innerHTML = children
  target.append(el)
  return mountPlaceholder(el)
}

/** Mounts what is on the page now, and whatever is added later. */
export function start(): void {
  const run = () => {
    mountWithin(document)
    new MutationObserver(() => mountWithin(document)).observe(document.body, {
      childList: true,
      subtree: true,
    })
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run, { once: true })
  } else {
    run()
  }
}
