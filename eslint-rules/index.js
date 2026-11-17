// @ts-check
// Project lint rules for the architecture guardrails. Registered in
// eslint.config.js as the `guardrails` plugin.
import path from 'node:path'

/** @typedef {import('eslint').Rule.RuleContext} RuleContext */

/**
 * The local store, the only code allowed to touch IndexedDB (ADR 0003 §9).
 * eslint.config.js and the rule's tests both import this, so they cannot drift.
 */
export const localStorePaths = ['src/lib/storage/local.ts', 'src/lib/storage/local/']

// A path relative to the project root, with forward slashes, so the rules
// behave the same on every platform and do not depend on where the repo lives.
/** @param {RuleContext} context */
function projectPath(context) {
  return path.relative(context.cwd, context.filename).split(path.sep).join('/')
}

/**
 * SvelteKit treats `*.server.*` files and `server/` directories as server-only
 * and refuses to bundle them for the browser. Its detection is disabled under
 * test, so a mistake would pass Vitest and fail only at build. This rule fails
 * the file at lint time, whatever `TEST` is set to.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const noServerOnlyFiles = {
  meta: {
    type: 'problem',
    docs: { description: 'Forbid server-only file names and directories in a static SPA' },
    schema: [],
  },
  create(context) {
    return {
      Program(node) {
        const file = projectPath(context)
        const serverNamed = /(^|\/)[^/]+\.server\.[^/]+$/.test(file)
        const serverDir = /(^|\/)server\//.test(file)
        if (serverNamed || serverDir) {
          context.report({
            node,
            message:
              'Server-only file names are not allowed in this static SPA (ADR 0002 §9). Rename it, or move the code to the API.',
          })
        }
      },
    }
  },
}

/**
 * Only the local store may touch IndexedDB (ADR 0003 §9). Options:
 * `allow`: project paths that may use IndexedDB. A trailing `/` allows a folder.
 *
 * @type {import('eslint').Rule.RuleModule}
 */
const noIndexeddbOutsideLocalStore = {
  meta: {
    type: 'problem',
    docs: { description: 'Restrict IndexedDB access to the local store' },
    schema: [
      {
        type: 'object',
        properties: { allow: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    /** @type {string[]} */
    const allow = context.options[0]?.allow ?? []
    const message =
      'IndexedDB is only for the local store (ADR 0003 §9). Go through the SaveStore interface instead.'

    /** @returns {boolean} */
    function allowed() {
      const file = projectPath(context)
      return allow.some((entry) => (entry.endsWith('/') ? file.startsWith(entry) : file === entry))
    }

    if (allowed()) {
      return {}
    }

    const globalHolders = new Set(['window', 'self', 'globalThis'])

    return {
      /** @param {import('estree').Identifier & { parent: any }} node */
      Identifier(node) {
        if (node.name !== 'indexedDB') {
          return
        }
        const parent = node.parent
        // `x.indexedDB` and `{ indexedDB: … }` name a property, not the global.
        if (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) {
          return
        }
        if (parent.type === 'Property' && parent.key === node && !parent.computed) {
          return
        }
        // In `{ indexedDB } = source` the binding is judged by its source,
        // in ObjectPattern below.
        if (parent.type === 'Property' && parent.parent?.type === 'ObjectPattern') {
          return
        }
        context.report({ node, message })
      },
      /** @param {import('estree').ObjectPattern & { parent: any }} node */
      ObjectPattern(node) {
        // `const { indexedDB } = window` and `({ indexedDB: x } = self)`
        // read the global without naming `window.indexedDB`.
        const parent = node.parent
        const source =
          parent.type === 'VariableDeclarator' && parent.id === node
            ? parent.init
            : parent.type === 'AssignmentExpression' && parent.left === node
              ? parent.right
              : null
        if (source?.type !== 'Identifier' || !globalHolders.has(source.name)) {
          return
        }
        for (const property of node.properties) {
          if (
            property.type === 'Property' &&
            !property.computed &&
            property.key.type === 'Identifier' &&
            property.key.name === 'indexedDB'
          ) {
            context.report({ node: property, message })
          }
        }
      },
      /** @param {import('estree').MemberExpression} node */
      MemberExpression(node) {
        const isIndexedDbProperty =
          !node.computed &&
          node.property.type === 'Identifier' &&
          node.property.name === 'indexedDB'
        if (
          isIndexedDbProperty &&
          node.object.type === 'Identifier' &&
          globalHolders.has(node.object.name)
        ) {
          context.report({ node, message })
        }
      },
    }
  },
}

/** @type {import('eslint').ESLint.Plugin} */
const guardrails = {
  meta: { name: 'guardrails' },
  rules: {
    'no-server-only-files': noServerOnlyFiles,
    'no-indexeddb-outside-local-store': noIndexeddbOutsideLocalStore,
  },
}

export default guardrails
