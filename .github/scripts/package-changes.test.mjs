import assert from 'node:assert/strict'
import { test } from 'node:test'

import { changedKeys } from './package-changes.mjs'

const root = {
  name: 'fm-squad-planner',
  workspaces: ['packages/shared'],
  scripts: { prepare: 'build shared', lint: 'lint all' },
  devDependencies: { 'vite-plus': '1.0.0' },
}

test('an unchanged file has no changed keys', () => {
  assert.deepEqual(changedKeys(root, structuredClone(root)), [])
})

test('a script edit names that script', () => {
  assert.deepEqual(
    changedKeys(root, { ...root, scripts: { ...root.scripts, lint: 'lint more' } }),
    ['scripts.lint'],
  )
})

test('an added or removed entry names it', () => {
  assert.deepEqual(
    changedKeys(root, { ...root, scripts: { prepare: 'build shared', test: 'test all' } }),
    ['scripts.lint', 'scripts.test'],
  )
})

test('a dependency bump names the dependency', () => {
  assert.deepEqual(changedKeys(root, { ...root, devDependencies: { 'vite-plus': '1.1.0' } }), [
    'devDependencies.vite-plus',
  ])
})

test('a new top-level field names it', () => {
  assert.deepEqual(changedKeys(root, { ...root, engines: { node: '>=26' } }), ['engines.node'])
  assert.deepEqual(changedKeys(root, { ...root, type: 'module' }), ['type'])
})

test('an array field is compared whole', () => {
  assert.deepEqual(changedKeys(root, { ...root, workspaces: ['packages/shared', 'apps/client'] }), [
    'workspaces',
  ])
})

test('a new file names every key', () => {
  assert.deepEqual(changedKeys({}, { name: 'x', dependencies: { zod: '^4' } }), [
    'name',
    'dependencies.zod',
  ])
})
