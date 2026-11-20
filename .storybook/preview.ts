import type { Preview } from '@storybook/svelte-vite'
import '@fontsource-variable/domine'
import '@fontsource-variable/national-park'
import '@fontsource/nova-mono'
// Without the stylesheet the stories render unstyled, and a mirror that
// matches them proves nothing.
import '../src/styles.css'

const preview: Preview = {
  globalTypes: {
    theme: {
      description: 'data-theme on <html>',
      toolbar: { icon: 'mirror', items: ['light', 'dark'], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: 'light' },
  decorators: [
    (story, context) => {
      document.documentElement.dataset.theme = context.globals.theme
      return story()
    },
  ],
  parameters: { layout: 'padded' },
}

export default preview
