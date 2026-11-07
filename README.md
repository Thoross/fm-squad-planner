# fm-squad-planner-client

The client half of FM Squad Planner — a squad-depth planning companion for
Football Manager. SvelteKit single-page app; the API is a separate deployment
in [`fm-squad-planner-server`](https://github.com/Thoross/fm-squad-planner-server).

Issues, specs and the wayfinder maps live outside this repo, in the Obsidian
vault at `~/Documents/FM Squad Planner`. See `CLAUDE.md`.

## Toolchain

Node is pinned in `mise.toml`. With [mise](https://mise.jdx.dev) installed:

```sh
mise install && npm install
```

## Commands

| Command             | What it does                                            |
| ------------------- | ------------------------------------------------------- |
| `npm run dev`       | Dev server                                              |
| `npm run build`     | Static build into `build/` (SPA, `index.html` fallback) |
| `npm run preview`   | Serve the production build                              |
| `npm run check`     | `svelte-check` against `tsconfig.json`                  |
| `npm run lint`      | Prettier check + ESLint                                 |
| `npm run format`    | Prettier write                                          |
| `npm run test:unit` | Vitest — a node project and a browser-mode project      |
| `npm run test:e2e`  | Playwright against the production build                 |
| `npm test`          | Both of the above                                       |

Vitest runs two projects: `server` (node, `*.test.ts` / `*.spec.ts`) and
`client` (real Chromium via `vitest-browser-svelte`, `*.svelte.test.ts` /
`*.svelte.spec.ts`). Playwright matches `**/*.e2e.ts`.

## Shapes worth knowing

- **No `svelte.config.js`.** SvelteKit 3 config, including the adapter, lives in
  the `sveltekit()` plugin in `vite.config.ts`.
- **`#lib`, not `$lib`** — declared in `package.json`'s `imports`.
- **`$app/state`, not `$app/stores`**; `$app/env`, not `$app/environment`.
- **Dark mode** is a custom `dark:` variant in `src/routes/layout.css`: it
  follows the OS preference, and `data-theme="light"|"dark"` on `<html>`
  overrides it. No JavaScript, so no flash of the wrong theme.
