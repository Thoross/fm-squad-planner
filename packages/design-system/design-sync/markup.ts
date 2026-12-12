// An example node as the markup a page in Claude Design writes: data-fm
// placeholders the bundle mounts, around plain elements and text.
import type { Node } from './examples.ts'

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const escapeAttr = (text: string) => escapeHtml(text).replaceAll("'", '&#39;')

export function html(node: Node, indent = ''): string {
  if (typeof node === 'string') return indent + escapeHtml(node)
  const kids = (children: Node[] | string | undefined) =>
    children === undefined
      ? ''
      : typeof children === 'string'
        ? escapeHtml(children)
        : `\n${children.map((child) => html(child, `${indent}  `)).join('\n')}\n${indent}`
  if ('tag' in node) {
    const cls = node.class ? ` class="${escapeAttr(node.class)}"` : ''
    return `${indent}<${node.tag}${cls}>${kids(node.children)}</${node.tag}>`
  }
  const props = node.props ? ` data-props='${escapeAttr(JSON.stringify(node.props))}'` : ''
  return `${indent}<div data-fm="${node.c}"${props}>${kids(node.children)}</div>`
}
