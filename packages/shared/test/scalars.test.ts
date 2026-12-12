import { expect, it } from 'vite-plus/test'
import { nonEmptyTextSchema, nullable } from '../src/index.js'

it('defaults omitted nullable fields to null and validates values that are supplied', () => {
  const schema = nullable(nonEmptyTextSchema)
  expect(schema.parse(undefined)).toBeNull()
  expect(schema.parse(null)).toBeNull()
  expect(schema.parse('  Alex  ')).toBe('Alex')
  expect(schema.safeParse('   ').success).toBe(false)
})
