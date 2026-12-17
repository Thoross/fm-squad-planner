import assert from 'node:assert/strict'
import { test } from 'node:test'

import { affected } from './lock-changes.mjs'

const lock = (overrides = {}) => ({
  '': { devDependencies: { 'vite-plus': '1.0.0' } },
  'apps/client': { dependencies: { svelte: '^5', '@thoross/shared': '0.5.0' } },
  'apps/server': { dependencies: { hono: '^4', zod: '^4' } },
  'packages/shared': { dependencies: { zod: '^4' } },
  'node_modules/@thoross/shared': { resolved: 'packages/shared', link: true },
  'node_modules/svelte': { version: '5.0.0', dependencies: { acorn: '^8' } },
  'node_modules/acorn': { version: '8.0.0' },
  'node_modules/hono': { version: '4.0.0' },
  'node_modules/zod': { version: '4.0.0' },
  'node_modules/vite-plus': { version: '1.0.0' },
  ...overrides,
})

const ran = (overrides) => {
  const result = affected(lock(), lock(overrides))
  return result === 'all' ? 'all' : [...result].sort()
}

test('a direct dependency bump runs only its workspace', () => {
  assert.deepEqual(ran({ 'node_modules/hono': { version: '4.1.0' } }), ['apps/server'])
})

test('a transitive bump runs the workspaces that reach it', () => {
  assert.deepEqual(ran({ 'node_modules/acorn': { version: '8.1.0' } }), ['apps/client'])
})

test('a dependency two workspaces share runs both', () => {
  assert.deepEqual(ran({ 'node_modules/zod': { version: '4.1.0' } }), [
    'apps/server',
    'packages/shared',
  ])
})

test('a nested copy runs its owner', () => {
  assert.deepEqual(ran({ 'apps/client/node_modules/svelte': { version: '4.0.0' } }), [
    'apps/client',
  ])
})

test('a copy nested under a package counts against that package only', () => {
  assert.deepEqual(ran({ 'node_modules/svelte/node_modules/zod': { version: '3.0.0' } }), [
    'apps/client',
  ])
})

test("a workspace's own entry runs that workspace", () => {
  assert.deepEqual(ran({ 'packages/shared': { dependencies: { zod: '^4.1' } } }), [
    'packages/shared',
  ])
})

test("the root's dependencies run everything", () => {
  assert.equal(ran({ 'node_modules/vite-plus': { version: '1.1.0' } }), 'all')
})

test('a package nothing depends on runs everything', () => {
  assert.equal(ran({ 'node_modules/orphan': { version: '1.0.0' } }), 'all')
})

test('an unchanged lockfile runs nothing', () => {
  assert.deepEqual(ran({}), [])
})
