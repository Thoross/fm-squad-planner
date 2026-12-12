// The build check (ADR 0013 §5): built for production, the flags module emits
// every flag as a file of its own and holds only their URLs, so a page fetches
// the flags its images ask for and no others. The dev server never inlines, so
// only a real build can show this.
import { describe, expect, it } from 'vite-plus/test'
import { build, type Rolldown } from 'vite'
import { NATION_COUNT, NATIONS } from '@thoross/fm-squad-planner-shared/catalogue'

async function built() {
  const result = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'src/lib/nations/flags.ts', formats: ['es'], fileName: 'flags' },
    },
  })
  return (Array.isArray(result) ? result[0] : result) as Rolldown.RolldownOutput
}

describe('the flags, built for production', () => {
  it('are each emitted as a file of their own, named by the lower-cased code', async () => {
    const { output } = await built()
    const flags = output
      .filter((file) => file.type === 'asset' && file.fileName.endsWith('.svg'))
      .map((file) => /([\w-]+?)(?:-[\w-]{8})?\.svg$/.exec(file.fileName.split('/').at(-1)!)![1])
    expect(flags.length).toBeGreaterThanOrEqual(NATION_COUNT)
    expect(flags).toEqual(expect.arrayContaining(NATIONS.map((n) => n.code.toLowerCase())))
  })

  it('leave the code holding URLs only, with no flag inlined', async () => {
    const { output } = await built()
    const code = output.filter((file) => file.type === 'chunk')
    expect(code).toHaveLength(1)
    expect(code[0].code).not.toContain('data:')
    expect(code[0].code).not.toContain('<svg')
  })
}, 60_000)
