import { globSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { defineConfig, normalizePath, lazyPlugins } from 'vite-plus'

const root = import.meta.dirname
const declarationConfig = resolve(root, 'tsconfig.build.json')
const catalogueFiles = ['catalogue/fm26-roles.json', 'catalogue/nations.json']

function formatDiagnostics(diagnostics: readonly ts.Diagnostic[]): string {
  return ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => root,
    getNewLine: () => ts.sys.newLine,
  })
}

export default defineConfig({
  build: {
    target: 'es2023',
    sourcemap: true,
    lib: {
      entry: {
        index: resolve(root, 'src/index.ts'),
        'catalogue/index': resolve(root, 'src/catalogue/index.ts'),
        'import-format/index': resolve(root, 'src/import-format/index.ts'),
      },
      formats: ['es'],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rolldownOptions: {
      external: ['zod'],
    },
  },
  plugins: lazyPlugins(() => [
    {
      name: 'shared-package-files',
      apply: 'build',
      buildStart() {
        // Type-only imports can be absent from the JavaScript module graph.
        if (this.meta.watchMode) {
          for (const file of globSync(['src/**/*.ts', 'tsconfig*.json'], { cwd: root })) {
            this.addWatchFile(resolve(root, file))
          }
        }

        // Check declarations before Vite clears the previous build.
        const config = ts.getParsedCommandLineOfConfigFile(
          declarationConfig,
          {},
          {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: (diagnostic) =>
              this.error(formatDiagnostics([diagnostic])),
          },
        )
        if (!config?.options.outDir) this.error('The declarations build needs an outDir.')
        if (config.errors.length > 0) this.error(formatDiagnostics(config.errors))
        const { outDir } = config.options
        const program = ts.createProgram(config.fileNames, config.options)
        const result = program.emit(undefined, (path, source) => {
          this.emitFile({ type: 'asset', fileName: normalizePath(relative(outDir, path)), source })
        })
        if (result.diagnostics.length > 0) this.error(formatDiagnostics(result.diagnostics))

        for (const fileName of catalogueFiles) {
          const path = resolve(root, 'src', fileName)
          this.addWatchFile(path)
          this.emitFile({ type: 'asset', fileName, source: readFileSync(path) })
        }
      },
    },
  ]),
})
