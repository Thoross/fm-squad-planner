// Builds the mirror bundle: design-sync/entry.ts as one IIFE assigning
// `window.FMSP`, every dependency (Svelte included) compiled in, CSS from
// component <style> blocks emitted beside it. Tailwind's utilities are built
// separately from design-sync/mirror.css by the Tailwind CLI.
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import pkg from '../package.json' with { type: 'json' }

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: here('..'),
  plugins: [
    {
      // The app's flags module globs node_modules; the mirror loads flags by URL.
      name: 'fmsp-flags-cdn',
      enforce: 'pre',
      resolveId(source) {
        if (source === '#lib/nations/flags.ts') return here('./flags-cdn.ts')
      },
    },
    svelte({ compilerOptions: { css: 'external' } }),
  ],
  define: {
    __FMSP_VERSION__: JSON.stringify(pkg.version),
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: here('../mirror/.build'),
    emptyOutDir: true,
    minify: true,
    cssCodeSplit: false,
    lib: {
      entry: here('./entry.ts'),
      name: 'FMSP',
      formats: ['iife'],
      fileName: () => 'bundle.js',
      cssFileName: 'components',
    },
  },
})
