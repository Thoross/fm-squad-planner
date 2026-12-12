import { describe, expect, it } from 'vite-plus/test'
import * as layout from '../../src/routes/+layout.ts'

// A static SPA (ADR 0008): served as files, so nothing renders on a server
// and nothing is prerendered.
describe('the root layout options', () => {
  it('renders only in the browser, never on a server or at build time', () => {
    expect(layout).toMatchObject({ ssr: false, prerender: false })
  })
})
