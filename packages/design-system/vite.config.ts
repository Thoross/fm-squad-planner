import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, lazyPlugins } from 'vite-plus'

// The base config Storybook and the mirror build extend.
export default defineConfig({
  plugins: lazyPlugins(() => [tailwindcss(), svelte()]),
  optimizeDeps: {
    exclude: ['@thoross/fm-squad-planner-shared'],
    include: ['bits-ui', 'tailwind-variants', 'cn'],
  },
})
