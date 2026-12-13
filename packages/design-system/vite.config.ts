import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, lazyPlugins } from 'vite-plus'

// The base config Storybook and the mirror build extend.
export default defineConfig({
  plugins: lazyPlugins(() => [tailwindcss(), svelte()]),
  optimizeDeps: {
    exclude: ['@thoross/fm-squad-planner-shared'],
    // zod comes in through the excluded shared package, so Vite would only
    // find it mid-run and reload the browser tests, ending the run early.
    include: ['bits-ui', 'tailwind-variants', 'cn', 'zod'],
  },
})
