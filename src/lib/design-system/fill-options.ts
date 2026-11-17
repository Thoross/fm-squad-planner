// Fill a <select> with one option per value, each its own label. An
// attachment rather than an {#each}: a compiled <option> carries a branch
// only its first render takes. `bind:value` still follows, since Svelte's
// select binding watches for options added later. The one select (ticket 05)
// replaces the native selects that use this.
import type { Attachment } from 'svelte/attachments'

export function fillOptions(values: readonly string[]): Attachment<HTMLSelectElement> {
  return (select) => {
    select.replaceChildren(...values.map((value) => new Option(value, value)))
  }
}
