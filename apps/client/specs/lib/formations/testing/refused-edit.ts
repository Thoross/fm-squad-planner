import type { EditResult } from '#lib/save/active-save.svelte.ts'

export function refusedFormationEdit(): EditResult {
  return {
    ok: false,
    reason: 'invalid',
    rejections: [
      {
        entity: 'formation',
        id: null,
        label: null,
        index: null,
        rule: 'shape',
        path: [],
        message: 'The store said no.',
      },
    ],
  }
}
