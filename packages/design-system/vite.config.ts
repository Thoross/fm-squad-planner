import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The base config Storybook and the mirror build extend.
export default defineConfig({
  plugins: [tailwindcss(), svelte()],
  optimizeDeps: {
    exclude: ['@thoross/fm-squad-planner-shared'],
    include: ['bits-ui', 'tailwind-variants', 'cn'],
  },
})
