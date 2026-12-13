#!/usr/bin/env node
/**
 * Every consumer must pin this package at exactly its own version.
 *
 * Client ADR 0001 makes the exact pin a decision rather than a nicety: the two
 * halves deploy independently, so a floating range would let the client apply
 * one rule set while the API applies another. In the monorepo the pin must
 * also equal this package's version, or npm will not link the workspace and
 * tries the registry instead.
 *
 * Usage: node scripts/check-consumer-pins.mjs
 */
import { readFile } from 'node:fs/promises'

const PACKAGE = '@thoross/fm-squad-planner-shared'
const CONSUMERS = ['apps/client', 'apps/server', 'packages/design-system']

const read = async (path) =>
  JSON.parse(await readFile(new URL(`../${path}/package.json`, import.meta.url), 'utf8'))

const { version } = await read('.')
console.log(`${PACKAGE}@${version}: checking consumer pins\n`)

const failures = []
for (const consumer of CONSUMERS) {
  const manifest = await read(`../../${consumer}`)
  const pin = manifest.dependencies?.[PACKAGE] ?? manifest.devDependencies?.[PACKAGE]
  if (pin === version) console.log(`  ok   ${consumer} pins ${pin}`)
  else failures.push(`${consumer} pins ${PACKAGE} as ${JSON.stringify(pin)}, not "${version}"`)
}

if (failures.length > 0) {
  console.error('\nFAIL')
  for (const failure of failures) console.error(`  - ${failure}`)
  process.exit(1)
}
console.log(`\nOK: every consumer pins ${version}`)
